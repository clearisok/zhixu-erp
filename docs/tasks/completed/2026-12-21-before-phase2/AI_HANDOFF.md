# 第一阶段 · 2026-12-21

chore/phase1-engineering-integration，基线 ab855176ee8721ed7e3e049a69850866b9be9269。[输入、验证和已知限制](tasks/active/phase1-integration-20261221.md) · [Issue 195](https://github.com/clearisok/zhixu-erp/issues/195)。

a5f48e72、e2ee9115 保留报价、Next、同步和调研历史。报价 0068/0069 已在本机 Next 账本核实，整合版同步 0070 仅在隔离库执行。遇原同步 0068 停止。继续使用原工作树，不从整合树启动已有库。

主测试 1067/1067、发布回归 191/191、迁移激活 8/8。另有 [#193 目录重采专项 6 项失败](https://github.com/clearisok/zhixu-erp/issues/193#issuecomment-7912974780)，未通过完整同步验收。缺少 pwsh 和 gh，待核实远端交付。未部署，不恢复 Worker 或启用清理。
