"""Site-only rate and bounded invoice trial for the pinned document engine."""

import json
import re
from decimal import Decimal, localcontext
from fractions import Fraction

from .plan_draft import make_plan


class AllocationError(ValueError):
    """An otherwise valid selection cannot be balanced within its limits."""


def parse_rule(header):
    # Only the private daemon supplies this header. Never use form fields or
    # silently revert to an old rate on an incompatible service version.
    try:
        rule = json.loads(header or "")
        fields = ("exchangeRate", "taxFactor", "upliftFactor")
        if not isinstance(rule, dict) or set(rule) != {"version", *fields}:
            raise ValueError
        if type(rule["version"]) is not int or rule["version"] < 0:
            raise ValueError
        for name in fields:
            value = rule[name]
            if not isinstance(value, str) or not re.fullmatch(r"[0-9]{1,3}(?:\.[0-9]{1,6})?", value):
                raise ValueError
        rate, tax, uplift = (Decimal(rule[name]) for name in fields)
        if not (0 < rate < 1000 and 1 <= tax <= 2 and 1 <= uplift <= 2):
            raise ValueError
        return rule["version"], rate * tax * uplift
    except (ValueError, RecursionError):
        raise ValueError("开票上限规则不可用，请刷新后重试。") from None


def _shares(goods, goal):
    """Allocate integer cents by original weights, each in [1, cap]."""
    if not goods:
        raise AllocationError("所选组没有可分摊的报关商品。")
    if any(cap < 1 for _, cap in goods.values()):
        raise AllocationError("有报关项上限不足 0.01 元，请核对明细。")
    if goal < len(goods):
        raise AllocationError("扣除固定金额后，每项商品至少需要分摊 0.01 元。")
    gap = goal - sum(cap for _, cap in goods.values())
    if gap > 0:
        raise AllocationError(f"所选报关项的可用额度还差 {Decimal(gap) / 100:.2f} 元。")
    if not gap:
        return {key: cap for key, (_, cap) in goods.items()}

    # Solve sum(clamp(scale * original, 1, cap)) = goal. At 1/original
    # a line starts sharing and at cap/original it becomes fixed again.
    # Sweep those exact ratios once, including when many lines hit a bound.
    events = []
    for weight, cap in goods.values():
        if cap == 1:
            continue
        events.append((Fraction(1, weight), weight, 1))
        events.append((Fraction(cap, weight), -weight, -cap))
    remaining = goal - len(goods)
    active = 0
    for ratio, delta, released in sorted(events):
        if active and ratio.numerator * active >= remaining * ratio.denominator:
            break
        remaining += released
        active += delta

    result = {}
    fractions = {}
    for key, (weight, cap) in goods.items():
        amount, fraction = divmod(remaining * weight, active)
        result[key] = min(cap, max(1, amount))
        if 1 <= amount < cap and fraction:
            fractions[key] = fraction
    # Largest remainders first. Ties retain the original statement order.
    missing = goal - sum(result.values())
    for key in sorted(fractions, key=fractions.get, reverse=True)[:missing]:
        result[key] += 1
    if sum(result.values()) != goal:
        raise AllocationError("分摊结果未核平，请核对明细。")
    return result


def _eligible(group, line):
    # Called before the engine adds monetary conflicts. A mismatch of names,
    # units, quantities or declaration numbers disqualifies the entire group.
    return not (group["issue"] or group["conflicts"] or line["fee"]) and bool(line["cap"])


def bounded_trial(groups, selected, target):
    fixed = {}
    goods = {}
    for key, group in groups.items():
        if key not in selected:
            continue
        for line in group["lines"]:
            amount = Decimal(line["original"])
            if _eligible(group, line):
                goods[line["id"]] = (int(amount * 100), int(Decimal(line["cap"]) * 100))
            else:
                fixed[line["id"]] = amount
    shares = _shares(goods, int((target - sum(fixed.values())) * 100))
    return {**fixed, **{key: Decimal(value) / 100 for key, value in shares.items()}}


def _trial_note(groups):
    changes = [
        Decimal(line["value"]) - Decimal(line["original"])
        for group in groups if group["selected"] for line in group["lines"]
    ]
    down = [-v for v in changes if v < 0]
    up = [v for v in changes if v > 0]
    parts = []
    if down:
        parts.append(f"{len(down)} 项调减 {sum(down):,.2f} 元")
    if up:
        parts.append(f"{len(up)} 项调增 {sum(up):,.2f} 元")
    summary = "，".join(parts) or "无需调整"
    return f"按上限分摊试算，{summary}。请核实结算范围、返利或补差后确认。"


def mount_plan(api, engine):
    from flask import g, request
    from werkzeug.local import LocalProxy

    original = engine.calculate

    def calculate(rows, target, choices=None, *, trial=False):
        # The parser accepts up to 14 fractional places. Keep the full product
        # until the engine truncates the aggregate for each declaration item.
        with localcontext() as context:
            context.prec = 60
            version, g.plan_factor = parse_rule(request.headers.get("X-Plan-Rule"))
            automatic = choices is None and not trial
            if automatic:
                groups = engine._build(rows)
                selected, _ = engine._match(groups, target)
                if any(
                    _eligible(group, line) and Decimal(line["original"]) > Decimal(line["cap"])
                    for key, group in groups.items() if key in selected
                    for line in group["lines"]
                ):
                    trial = True
                    choices = {
                        key: {line["id"]: line["original"] for line in group["lines"]}
                        for key, group in groups.items() if key in selected
                    }
            try:
                result = original(rows, target, choices, trial=trial)
            except AllocationError as error:
                if not automatic:
                    raise
                result = original(rows, target)
                result["note"] = f"无法按上限分摊。{error} " + result["note"]
            if result["trial"]:
                result["note"] = _trial_note(result["groups"])
            result["ruleVersion"] = version
            result["_plan"] = make_plan(rows, result, getattr(g, "plan_existing", None))
            return result

    # Bind once inside this private worker, never change a global Decimal for
    # an individual request. The separate received-invoice module is untouched.
    engine.RATE = LocalProxy(lambda: g.plan_factor)
    engine._trial = bounded_trial
    engine.calculate = calculate
    engine.mount(api)
