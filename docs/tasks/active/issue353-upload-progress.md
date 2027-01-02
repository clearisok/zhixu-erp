# #353 · 文件上传进度

2027-01-02 · [用户追加要求](https://github.com/clearisok/zhixu-erp/issues/353#issuecomment-8306634837) · [此前的合同队列](issue353-contract-queue.md)

用户明确要求修正上传进度、隔离验证并提交独立 PR。V2 仅调整发票与合同上传页从浏览器发送到 WeaveOps 的反馈及断线回查。分支 `fix/353-upload-progress` 从干净的 `bb19c70fa2babb5e1825d23cd9161a2f97fc2965` 开始。未授权合并、部署或操作真实单据。

## 为什么会一直显示 0 B

固定助手的 `batches.js` 在 `pump` 内创建批次。原 `uploadChunk` 通过站内适配的 fetch 发出分块，收到 JSON 回执后才累加 `result.received - pos`。原 `renderTransfer` 只读这个确认量。助手每块最多 4 MiB，2 MiB 文件只有一块。连接检查、建批、传输及等待整块回执期间，页面都可能停在 0 B。

[站内适配](../../../server/toolbox-site.ts)保留原批次、请求号、并发数、文件限制和手动继续入口。[请求层](../../../public/toolbox-kit/desk.js)复用原会话和权限处理，只有同源分块 POST 使用 [XHR 上传事件](../../../public/toolbox-kit/transfer.js)。浏览器已发送量按已确认的前缀和各在途分块的发送量汇总。接收位置只随清单、有效回执或回查变化。8 秒无进展只改变提示，不推算速度、字节或剩余时间。

## 实际页面复现

隔离 Chrome 使用 2,097,152 字节的合成 PDF，上行限速 320 KiB/s，批次响应延迟 1 秒。回环代理独立统计请求体并在助手应答后延迟回传，旧版延迟 2.6 秒，新版延迟 10.4 秒以覆盖长等待。下表为两次独立运行，从选择文件开始计时。浏览器发送缓冲和代理收包时刻会有差异。截图紧随样本采集，可能多出一帧。耗时只用于复现。

| 版本与截图 | 秒 | 代理已收到的字节 | 页面显示 |
| --- | ---: | ---: | --- |
| [原版准备](evidence/issue353-upload-progress/before-prepare.png) | 0.358 | 0 | 0 B |
| [原版发送](evidence/issue353-upload-progress/before-sending.png) | 2.230 | 360,448 | 0 B |
| [原版中途](evidence/issue353-upload-progress/before-middle.png) | 5.042 | 1,277,952 | 0 B |
| [原版等待](evidence/issue353-upload-progress/before-waiting.png) | 7.842 | 2,097,152 | 0 B，9.741 秒仍未变 |
| [新版准备](evidence/issue353-upload-progress/prepare.png) | 0.006 | 0 | 正在准备上传，无进度条 |
| [新版发送](evidence/issue353-upload-progress/sending.png) | 1.607 | 163,840 | 浏览器已发送 180,224 字节，8% |
| [新版中途](evidence/issue353-upload-progress/middle.png) | 4.460 | 1,097,728 | 浏览器已发送 1,114,112 字节，53% |
| [新版等待](evidence/issue353-upload-progress/waiting.png) | 7.518 | 2,097,152 | 浏览器已发送 100%，等待 WeaveOps 确认 |
| [手机长等待](evidence/issue353-upload-progress/waiting-390.png) | 15.510 | 2,097,152 | 仍在等待接收回执，请勿重复导入 |

## 接收、回查与防重

- 回执晚到且后台已结束时，[提示查看批次结果](evidence/issue353-upload-progress/received-390.png)。[两份并发](evidence/issue353-upload-progress/multiple-390.png)时浏览器已发送 560 KB，WeaveOps 确认 256 KB 和 1/2 份。两份接收后显示[后台识别、核对中](evidence/issue353-upload-progress/background-390.png)。合同复核仍只入队，最终由本人统一确认。
- 5 MiB 文件首块已接收后截断响应体。页面[回查原文件位置](evidence/issue353-upload-progress/readback.png)一次，POST 偏移依次为 0 和 4,194,304，代理共收到 5,242,880 字节。另一次让回查连续失败三次，页面停在[继续传输](evidence/issue353-upload-progress/interrupted.png)。手动继续沿用原批次，已接收的文件没有再次 POST。
- 在复用连接上直接断开且尚未返回响应头时，Chrome 可能在应用收到异常前自行重试相同偏移。服务端沿用原偏移校验。此处截断已开始返回的响应体，稳定触发应用回查，不承诺浏览器底层连接只发一次。

## 复测入口

[浏览器回归](../../../server/integration/toolbox-writes-ui.integration.test.mjs)使用临时 PostgreSQL、临时工具目录、固定助手和模拟上游。[隔离代理和采样](../../../server/integration/toolbox-transfer-fixture.mjs)只监听回环地址，断言模拟写入记录为空。[单元测试](../../../tests/toolbox-transfer.test.mjs)覆盖停滞、重复事件、无进展重试、权限拒绝及异常回执。已在独立测试环境执行以下命令，完整回归与 CI 结论回链原 Issue。

```sh
node --test tests/toolbox-transfer.test.mjs
WEAVEOPS_DRILL_EVIDENCE=1 node --import tsx --test --test-concurrency=1 --test-name-pattern="real transfer bytes" server/integration/toolbox-writes-ui.integration.test.mjs
```
