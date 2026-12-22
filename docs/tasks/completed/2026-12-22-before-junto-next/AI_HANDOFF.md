# 本机整合版 · 当前恢复点

2026-12-22 · feat/weaveops-cargo-local · main **ab855176ee8721ed7e3e049a69850866b9be9269** · 本机应用构建 **2c88a455381d90dfc35c4ef0c632321254b7083b**。后续交付记录与应用构建分开核对。

先读[当前状态](CURRENT_STATE.md)、[使用及恢复边界](features/LOCAL_EDITION.md)、[第八至十四阶段检查](tasks/active/local-edition-20261222.md)和[岗位签收](tasks/active/phase7-prelaunch-20261221.md#另列待签收项)。本机应用使用独立工作区与冷备，交付后停机。只从 WeaveOps.app 打开本机副本，旧演示启动器继续保留。测试及恢复仅在新建演练目录。原库、交付目录、原始快照及配对备份不得覆盖。没有部署或恢复自动同步授权。

本机工程已核验。Git 正常推送被拒绝，未核实远端代码，未开 PR。保留本机检查点，认证恢复后依 AGENTS.md 核实当前 HEAD 再做一次安全交付，不用文件接口替代。需求 [#201](https://github.com/clearisok/zhixu-erp/issues/201) 仍待用户验收。
