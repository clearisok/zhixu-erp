# Next 艾诺科目录与整票到厂 · #224 v3

2026-12-23 · [授权、部署与回退](tasks/active/issue224-next.md) · [此前接力](tasks/completed/2026-12-23-before-224/AI_HANDOFF.md)

分支 feat/224-next-direct-ainuoke。main d7a5c6855aee39770a436ed5ed7739ee939a1948，承接 #223 的 23ea2610486c304af4a9be654dfe04f5e09de2b5。采集 08deb106、投影 115970a2、网页兼容与运行版本 **47fc626e1d6e3cdd009607ccec954e841337ed68**。这是 v2 的线上起点。

现有 Next 部署已开启直接读取，保留各自固定版本的个人服务及前一版回退包。不要用原始 Compose 模板整站覆盖，不回写旧来源。按 [D224](DECISION_LOG.md) 核实发票归属与日期。未合并 main，待用户业务验收。

v3 从 a3c6d7bb 继续，明确批准主表持续读取和备份演练后启用 Next。优先核对完整原号，快递仅多号按日归批，空运 6 天。实现 94a73a86，Junto Next 实际运行 **b77ed9e91148744e405ba565329d4dc79ea809ee**。已核对备份恢复、隔离接口、浏览器与线上首批数据。v2 货物指针仅供回退，勿直接复用为新批次。见[本轮记录](tasks/active/issue224-next.md)。
