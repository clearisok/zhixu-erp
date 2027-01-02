import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { bootstrapAdmin } from "../auth/bootstrap.js";
import { currentGrants, type ToolGrants } from "../auth/toolbox-grants.js";
import { nextToolbox } from "../toolbox.js";
import { serveGrantChecks, verifyGrant } from "../personal-ainuoke/grant-check.js";
import { startCommercialSecurityFixture } from "./commercial-security-fixture.js";
import type { TeamUser } from "../../features/permissions/server/team-access-client.js";

test("toolbox · independent per-user grants, live revocation and legacy pair", async t => {
  const legacy = [randomUUID(), randomUUID()];
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: "test",
    WEAVEOPS_NEXT_TOOLBOX: "1", WEAVEOPS_EDGE_ONLY: "1", WEAVEOPS_TOOLBOX_WRITES: "0",
    WEAVEOPS_EDGE_UPLOADS: "1", WEAVEOPS_EDGE_REVIEW_DRAFTS: "1", WEAVEOPS_TOOLBOX_MANAGED: "1",
    WEAVEOPS_TOOLBOX_ACTIONS: "upload,plan,review", WEAVEOPS_PLAN_DRAFTS: "1",
    WEAVEOPS_TOOLBOX_UPLOAD_USERS: legacy.join(","), WEAVEOPS_TOOLBOX_RECONCILE_USERS: legacy.join(","),
    WEAVEOPS_EDGE_UPLOAD_USERS: legacy.join(","), WEAVEOPS_EDGE_REVIEW_USERS: legacy.join(","),
  };
  const toolbox = nextToolbox(env, {
    intranet: true, writes: false, assets: new Map(), socket: "/unused",
    render: (_req, res, _actor, _item, allowed, _plan, edge) => res.end(JSON.stringify({allowed,edge})),
  })!;
  const managed = toolbox.managedGrants!;
  assert.throws(() => nextToolbox({...env, WEAVEOPS_EDGE_AUTO_UPLOAD_USERS:legacy[0]}, toolbox.site));
  assert.throws(() => nextToolbox({...env, WEAVEOPS_EDGE_ONLY:"0"}, toolbox.site));
  const x = await startCommercialSecurityFixture(undefined, undefined, toolbox);
  t.after(x.close);
  const root = await mkdtemp(join(tmpdir(), "grant-"));
  const path = join(root, "check.sock");
  const checks = await serveGrantChecks(x.pool, managed, path);
  t.after(async () => {
    if (checks.listening) await new Promise<void>(resolve => checks.close(() => resolve()));
    await rm(root, { recursive: true, force: true });
  });
  const password = randomUUID();
  await bootstrapAdmin(x.pool, {username:"admin326",displayName:"测试管理员",password});
  const login = async (username:string) => {
    const r = await x.request("/api/v1/auth/login", undefined, {username,password}, "POST");
    assert.equal(r.response.status, 200);
    return r.response.headers.get("set-cookie")!.split(";")[0];
  };
  const admin = await login("admin326");
  const directory = async () => (await x.request("/api/v1/team-access",admin)).body;
  const command = (body: unknown, cookie=admin) => x.request("/api/v1/team-access",cookie,body,"POST");
  const user = async (id: string): Promise<TeamUser> => (await directory()).users.find((u: TeamUser) => u.id === id);
  const save = (u: TeamUser, toolbox: ToolGrants) => ({
    action:"update",id:u.id,expectedVersion:u.version,name:u.name,status:"active",roleIds:u.roleIds,requestId:randomUUID(),toolbox,
  });
  const both = {upload:true,review:true}, neither = {upload:false,review:false};
  const create = (name:string) => ({
    account:name,name,password,action:"create",roleIds:["role-team-quote-manager"],requestId:randomUUID(),
  });
  const list = await directory();
  assert.equal(list.toolboxEnabled,true);
  assert.deepEqual(list.users.find((u:TeamUser)=>u.account==="admin326").toolbox,neither);
  const audit = await x.user("admin-looking",["user_permissions.view","user_permissions.manage"]);
  assert.equal((await command({...create("forbidden"),toolbox:both},audit)).response.status,403);
  for(const toolbox of [null,{upload:true},{...both,auto:true},{...both,review:"true"}]){
    assert.equal((await command({...create("malformed"),toolbox})).response.status,400);
  }
  for (const [index,id] of legacy.entries()) {
    await command({...create("member"+index),requestId:id});
    assert.deepEqual((await user(id)).toolbox,neither);
    // Only accounts marked by the migration inherit both original lists.
    await x.pool.query("INSERT INTO toolbox_user_grants(user_id,legacy) SELECT id,true FROM app_users WHERE public_id=$1",[id]);
    assert.deepEqual((await user(id)).toolbox,both);
  }
  const prior = await user(legacy[0]);
  const stale = (await currentGrants(x.pool,managed,prior.id)).revision!;
  assert.equal(await verifyGrant(path,prior.id,"upload",stale),true);
  assert.equal(await verifyGrant(path,legacy[1],"upload",stale),false);
  const revoke = save(prior,neither);
  assert.equal((await command(revoke)).response.status,200);
  assert.equal((await command(revoke)).body.replayed,true);
  assert.equal((await command({...revoke,toolbox:both})).response.status,409);
  assert.equal((await command(save(prior,both))).response.status,409);
  assert.deepEqual((await user(prior.id)).toolbox,neither);
  assert.deepEqual((await user(legacy[1])).toolbox,both);
  assert.equal(await verifyGrant(path,prior.id,"upload",stale),false);
  const log = await x.pool.query("SELECT * FROM operation_logs WHERE entity_id=$1 AND action='修改账号'",[prior.id]);
  assert.equal(log.rowCount,1);
  assert.match(JSON.stringify(log.rows),/合同及发票上传/);
  assert.doesNotMatch(JSON.stringify(log.rows),new RegExp(password));

  const body = {...create("new.member"),toolbox:{upload:true,review:false}};
  const created = await command(body);
  assert.equal(created.response.status,200);
  const person = created.body.user;
  const cookie = await login(body.account);
  const page = (name: string) => x.request("/toolbox/"+name,cookie);
  const catalog = async () => (await x.request("/api/v1/toolbox",cookie)).body.entries.map((t:{id:string})=>t.id);
  assert.deepEqual(await catalog(),["upload","plan"]);
  assert.deepEqual((await page("upload")).body.edge,{upload:true,review:false,autoUpload:false});
  for (const route of ["reconcile", "reconcile/invoices"]) {
    const denied = await fetch(x.base + "/toolbox/" + route, {headers:{Cookie:cookie},redirect:"manual"});
    assert.equal(denied.status,403);
    assert.doesNotMatch(await denied.text(), /id="(?:review|payment)Form"/);
  }
  const revision = (await currentGrants(x.pool,managed,person.id)).revision!;
  assert.equal(await verifyGrant(path,person.id,"upload",revision),true);
  assert.equal(await verifyGrant(path,person.id,"review",revision),false);
  assert.equal((await command(save(person,{upload:false,review:true}))).response.status,200);
  assert.deepEqual(await catalog(),["plan","review"]);
  assert.deepEqual((await page("reconcile")).body.edge,{upload:false,review:true,autoUpload:false});
  assert.deepEqual((await page("reconcile/invoices")).body.edge,{upload:false,review:true,autoUpload:false});
  const denied = await fetch(x.base+"/api/v1/toolbox/tasks/batches/"+"d".repeat(32)+"/submit",{
    method:"POST",headers:{Cookie:cookie,Origin:x.origins[0],"Content-Type":"application/json","X-Zhixu-Request":"1",
      "X-Zhixu-Current-User":person.id,"X-Tool-Upload":"1","X-Tool-Grant":revision},body:"{}"});
  assert.equal(denied.status,403);
  assert.equal(await verifyGrant(path,person.id,"upload",revision),false);
  await command(save(await user(person.id),both));
  assert.equal(await verifyGrant(path,person.id,"upload",revision),false);
  assert.deepEqual(await catalog(),["upload","plan","review"]);
  const granted = await user(person.id);
  const live = (await currentGrants(x.pool,managed,person.id)).revision!;
  assert.equal((await command({action:"revoke-sessions",requestId:randomUUID(),id:person.id,expectedVersion:granted.version})).response.status,200);
  assert.equal(await verifyGrant(path,person.id,"upload",live),false);
  const fresh = await user(person.id);
  assert.deepEqual(fresh.toolbox,both);
  const beforeDisable = (await currentGrants(x.pool,managed,person.id)).revision!;
  assert.equal((await command({...save(fresh,both),status:"inactive"})).response.status,200);
  assert.equal(await verifyGrant(path,person.id,"review",beforeDisable),false);
  const inactive = await user(person.id);
  assert.equal((await command({action:"archive",id:person.id,expectedVersion:inactive.version,requestId:randomUUID()})).response.status,200);
  assert.equal((await currentGrants(x.pool,managed,person.id)).upload,false);
  assert.equal((await x.pool.query("SELECT count(*) n FROM toolbox_plan_events")).rows[0].n,"0");
  const valid = (await currentGrants(x.pool,managed,legacy[1])).revision!;
  assert.equal(await verifyGrant(path,legacy[1],"upload",valid),true);
  await new Promise<void>(resolve => checks.close(() => resolve()));
  assert.equal(await verifyGrant(path,legacy[1],"upload",valid),false);
  assert.deepEqual(x.errors,[]);
});
