export type Group = { id: string; name: string; ids: string[] };
export type GroupOrder = {
  id: string;
  contract: string;
  style: string;
  factoryStyle: string;
  brand: string;
  status: string;
  quantity: number | null;
  contractDeliveryDate: string | null;
};

export function groupId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  // randomUUID is unavailable on local HTTP origins, but getRandomValues works there.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}

export function nameError(groups: Group[], label = "订单组", reserved: string[] = []) {
  const seen = new Set(reserved);
  for (const group of groups) {
    const name = group.name.trim();
    if (!name) return "请输入" + label + "名称";
    if ([...name].length > 40) return label + "名称不能超过 40 个字符";
    if (/[\p{Cc}\p{Cs}]/u.test(name)) return label + "名称含有无效字符";
    const key = name.normalize("NFKC").toLowerCase();
    if (seen.has(key)) return label + "名称重复";
    seen.add(key);
  }
  return "";
}

export function copyPreview(groups: Group[], sources: string[], members: Set<string>) {
  const from = new Set(sources);
  const raw = groups.filter((group) => from.has(group.id)).flatMap((group) => group.ids);
  const additions = [...new Set(raw)].filter((id) => !members.has(id));
  return {
    additions,
    duplicates: raw.length - additions.length,
    total: members.size + additions.length,
  };
}

// Build the lookup from the complete authorized catalog, independent of filters,
// pages and group membership. A second visible order always makes a match ambiguous.
export function matchOrders(orders: GroupOrder[], input: string, members: Set<string>) {
  const tokens = new Set(
    input
      .toUpperCase()
      .split(/[\s,，;；]+/)
      .filter(Boolean),
  );
  const hits = new Map<string, Map<string, string>>();
  for (const order of orders) {
    for (const value of [order.contract, order.style, order.factoryStyle]) {
      const key = value.trim().toUpperCase();
      if (!tokens.has(key)) continue;
      const matches = hits.get(key) ?? new Map<string, string>();
      matches.set(order.id, order.contract);
      hits.set(key, matches);
    }
  }
  const found = new Set<string>();
  const existing: string[] = [],
    missing: string[] = [],
    ambiguous: string[] = [];
  for (const token of tokens) {
    const matches = hits.get(token);
    if (!matches) missing.push(token);
    else if (matches.size > 1)
      ambiguous.push(token + "（" + [...matches.values()].join("、") + "）");
    else {
      const [id] = matches.keys();
      if (members.has(id)) existing.push(token);
      else found.add(id);
    }
  }
  return { found: [...found], existing, missing, ambiguous };
}
