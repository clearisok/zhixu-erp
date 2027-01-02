# 织序 Next · 个人会话恢复 v1

2027-01-02 · main **afecb4a7e952dbd6e615905f055862c541fbae02** · [#348](https://github.com/clearisok/zhixu-erp/issues/348) · [个人会话恢复 v1](https://github.com/clearisok/zhixu-erp/issues/348#issuecomment-8298339824) · [范围和隔离验收](tasks/active/issue348-recovery.md)

独立分支 `feat/module-348` 从干净的 `73311721246cfbeae0c3658262a166b67f30b0f2` 开始，开发期间快进至上列 #344 主线。保留[原接力](tasks/completed/2027-01-02-348-main/AI_HANDOFF.md)和[原状态](tasks/completed/2027-01-02-348-main/CURRENT_STATE.md)。

先核查[个人内网通道](features/NEXT_EDGE.md)和[自动连接规则](features/AINUOKE_API_SYNC.md)。恢复只使用本人已有配置。通道不可用或登录未获确认时禁止猜测结果。重连后不得继承上次操作的确认。

核验分支交付和隔离测试见 [#348](https://github.com/clearisok/zhixu-erp/issues/348)。尚无合并、部署、生产访问或真实业务验收授权。
