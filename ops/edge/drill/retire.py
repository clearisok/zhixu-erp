"""Retirement engine. Not installed by the seven-day reporting release.

There is deliberately no shell entry point, timer or authorization file for
this component. Authorization is a separate deployment decision. The host
broker is given a tag + previously observed full IDs, never raw Docker args.
"""
from pathlib import Path
import os
import shutil
import time

import drill as dr


def scheduled(now, *, prior, approval, broker, log, check_service):
    """One scheduled invocation. 'prior' is the last durable result for this day.

    No catch-up after a partial batch, a revoked authorization or a crash.
    A busy retry always rebuilds the plan from current inventory.
    """
    require_time = now.astimezone(dr.ZONE)
    hour = require_time.hour
    if require_time.minute != 45 or hour not in (3, 4, 5):
        return "outside-window"
    if (hour == 3 and prior is not None) or (hour > 3 and prior != "busy"):
        return "no-replay"
    if approval is None or approval.valid() is not True:
        return "disabled"
    try:
        with dr.lock(dr.ROOT/"checks/release213.lock", shared=True):
            entries, _ = dr.inventory()
            rows = dr.containers()
            keep = dr.protections(rows)
            planned = [dr.candidate(entry["tag"], rows, keep, time.time()) for entry in entries
                       if entry["reason"] == "candidate"]
    except dr.Blocked as exc:
        if str(exc) in ("busy-lock", "publish-active", "load", "channel"):
            return "busy"
        raise
    log("executing", require_time.date().isoformat())
    retire(planned, approval=approval, broker=broker, log=log, check_service=check_service)
    return "done"


def batches(items):
    count = size = 0
    batch = []
    for item in sorted(items, key=lambda i: i["tree"]["latest"]):
        n = item["tree"]["bytes"]
        if n > 15*dr.GIB:
            raise dr.Blocked("oversize")
        if count == 0:
            yield [item]
        else:
            if len(batch) == 5 or size+n > 15*dr.GIB:
                yield batch
                size, batch = 0, []
            size += n
            batch.append(item)
        count += 1
    if batch:
        yield batch


class StoppedOnly:
    """The privileged end of the limited interface. No force, no volume deletion."""

    def detach(self, tag, expected):
        rows = dr.containers()
        job = dr.load_job(tag)
        _, group = dr.members(tag, rows, job["pin"])
        ids = sorted(x["id"] for x in group)
        dr.require(ids and ids == expected and dr.stopped(group), "refused-detach")
        result = dr.docker("container", "rm", *ids).splitlines()
        dr.require(sorted(result) == ids, "partial-detach")


def clear_path(item, parent, log):
    tag = item["tag"]
    root, _, _ = dr.identity(tag)
    dr.require(parent == dr.ROOT/"rehearsal" and root.parent == parent, "scope")
    dr.private(parent)
    dr.require(shutil.rmtree.avoids_symlink_attacks, "unsafe-platform")
    fd = os.open(parent, os.O_RDONLY | os.O_NOFOLLOW | os.O_DIRECTORY)
    try:
        dr.require(dr.footprint(root) == item["tree"] and not item["tree"]["unsafe"], "changed-tree")
        dr.require(os.stat(tag, dir_fd=fd, follow_symlinks=False).st_ino == item["tree"]["inode"]
                   and os.fstat(fd).st_ino == parent.stat().st_ino, "moved-tree")
        log("removing", tag)
        shutil.rmtree(tag, dir_fd=fd)
        dr.require(not os.path.lexists(root), "partial-removal")
    finally:
        os.close(fd)


def retire(planned, *, approval, broker, log, check_service):
    """Fail closed. Approval must be verified separately at the point of use.

    The controller must durably record each transition. A partial detach is
    never replayed, because eligibility requires the original container IDs.
    """
    dr.require(approval is not None and approval.valid() is True, "disabled")
    dr.require(len({i["tag"] for i in planned}) == len(planned), "duplicate")
    for batch in batches(planned):
        for item in batch:
            tag = item["tag"]
            d, _, _ = dr.identity(tag)
            with dr.lock(dr.STATE/(tag+".lock")), dr.lock(dr.ROOT/"checks/release213.lock"):
                dr.idle_window()
                rows = dr.containers()
                service = dr.live(rows)[0]
                start = shutil.disk_usage(dr.ROOT).free
                dr.require(approval.valid() is True and check_service() is True, "not-ready")
                dr.require(dr.candidate(tag, rows, dr.protections(rows), time.time()) == item, "changed-plan")
                log("validated", tag)
                dr.idle_window()
                dr.require(approval.valid() is True, "disabled")
                broker.detach(tag, item["ids"])
                log("detached", tag)
                rows = dr.containers()
                dr.require(not any(x["id"] in item["ids"] or x["tag"] == tag or
                                   any(dr.related(Path(m["Source"]).resolve(), d) for m in x["mounts"])
                                   for x in rows), "new-reference")
                dr.require(dr.live(rows)[0] == service, "service-change")
                dr.marker(tag)
                dr.shutdown_tree(d)
                dr.no_users(d)
                dr.idle_window()
                dr.require(approval.valid() is True, "disabled")
                clear_path(item, dr.ROOT/"rehearsal", log)
                dr.require(dr.backup(tag, item["db"], True) == item["manifest"], "post-backup")
                dr.require(dr.live(dr.containers())[0] == service and check_service() is True, "post-health")
                log("verified", tag, item["tree"]["bytes"], shutil.disk_usage(dr.ROOT).free-start)
