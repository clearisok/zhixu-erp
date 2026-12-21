import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

// Called by the normal formal Quote suite as well as its focused local run.
// All writes target that suite's disposable PostgreSQL/memory storage/profile.
export async function runAttachmentUploadAcceptance({ t, command, sessionId, evaluate, navigate, hasText, labelInput, click, until, isolated, temp, requests }) {
  for (const width of [1440, 390]) await t.test(`actual ${width}px: 279KB PRJ, known rejection, partial batch, unknown write and post-commit read`, { timeout: 150_000 }, async () => {
    await command('Emulation.setDeviceMetricsOverride', { width, height: width === 390 ? 844 : 1000, deviceScaleFactor: 1, mobile: width === 390 }, sessionId);
    const id = await evaluate(`(async()=>{const r=await fetch('/api/v1/quotes',{method:'POST',headers:{'Content-Type':'application/json','X-Zhixu-Request':'1'},body:'{}'});if(!r.ok)throw new Error('disposable Quote setup failed');return (await r.json()).quote.quote.id})()`);
    const read = () => evaluate(`fetch('/api/v1/quotes/'+${JSON.stringify(id)}).then(r=>r.json()).then(b=>b.quote)`);
    const detail = `/quote-center/detail?id=${id}`;
    await navigate(detail); await hasText('Server 报价 · v1');
    const bytes = Buffer.alloc(279 * 1024, 0x50);
    const prj = join(temp, `synthetic-pattern-${width}.prj`), empty = join(temp, `empty-${width}.prj`);
    await writeFile(prj, bytes); await writeFile(empty, Buffer.alloc(0));
    const filesTab = async () => {
      await evaluate(`document.querySelectorAll('#quote-section-attachments [role=tab]')[1].click()`);
      await until(() => evaluate(`document.querySelectorAll('#quote-section-attachments [role=tab]')[1].getAttribute('aria-selected')==='true'`), 'actual files tab selected');
    };
    const upload = async paths => {
      const doc = await command('DOM.getDocument', {}, sessionId);
      const input = await command('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#quote-section-attachments input[type=file]:not([accept])' }, sessionId);
      assert.ok(input.nodeId);
      await command('DOM.setFileInputFiles', { nodeId: input.nodeId, files: paths }, sessionId);
    };
    const version = expected => until(async () => (await read()).version === expected, `actual attachment version ${expected}`);
    const idle = () => until(() => evaluate(`!document.querySelector('.qc-attachment-upload-status')`), 'upload UI settled');
    const assertDraft = name => evaluate(`[...document.querySelectorAll('input')].some(n=>n.value===${JSON.stringify(name)})`).then(found => assert.equal(found, true));
    const noBlock = async () => assert.equal(await evaluate(`document.body.innerText.includes('Server 写入需核对')`), false);
    const uploads = () => requests.filter(r => r.method === 'POST' && r.path.includes(id) && r.path.endsWith('/attachments')).length;
    await filesTab();
    await labelInput('款式名称', 'PRJ-DIRTY-DRAFT');
    await upload([prj]); await version(2); await hasText(`synthetic-pattern-${width}.prj`); await idle(); await assertDraft('PRJ-DIRTY-DRAFT');
    const record = await read(), revisionId = record.quote.defaultRevisionId;
    const attachmentId = record.quote.revisions.find(r => r.revisionId === revisionId).fileAttachmentIds[0];
    const downloaded = await evaluate(`fetch('/api/v1/quotes/'+${JSON.stringify(id)}+'/revisions/'+${JSON.stringify(revisionId)}+'/attachments/'+${JSON.stringify(attachmentId)}+'/download').then(r=>r.arrayBuffer()).then(b=>Array.from(new Uint8Array(b)))`);
    assert.equal(createHash('sha256').update(Buffer.from(downloaded)).digest('hex'), createHash('sha256').update(bytes).digest('hex'));
    await click('保存草稿'); await version(3); assert.equal((await read()).quote.revisions[0].baseInfo.styleName, 'PRJ-DIRTY-DRAFT');

    await labelInput('款式名称', 'AFTER-REJECTION');
    await upload([empty]); await hasText('文件为空或超过上传大小限制'); await idle(); await noBlock(); await assertDraft('AFTER-REJECTION');
    assert.equal((await read()).version, 3); assert.equal(uploads(), 2);
    await click('保存草稿'); await version(4);
    // A mixed batch keeps its committed prefix and allows an explicit draft save.
    await labelInput('款式名称', 'PARTIAL-BATCH-DRAFT');
    await upload([prj, empty]); await hasText('已上传 1 个附件；当前文件未上传'); await idle(); await noBlock(); await assertDraft('PARTIAL-BATCH-DRAFT');
    assert.equal((await read()).quote.revisions[0].fileAttachmentIds.length, 2); assert.equal(uploads(), 4);
    await click('保存草稿'); await version(6);
    await isolated();
    if (process.env.ZHIXU_ATTACHMENT_QA_DIR) {
      const dir = resolve(process.env.ZHIXU_ATTACHMENT_QA_DIR); await mkdir(dir, { recursive: true });
      await evaluate(`document.getElementById('quote-section-attachments').scrollIntoView()`);
      const image = await command('Page.captureScreenshot', { format: 'png' }, sessionId);
      await writeFile(join(dir, `synthetic-prj-${width}.png`), Buffer.from(image.data, 'base64'));
    }

    await labelInput('款式名称', 'UNKNOWN-RETAINS-DRAFT');
    await command('Fetch.enable', { patterns: [{ urlPattern: `*/api/v1/quotes/${id}/revisions/*/attachments?*`, requestStage: 'Request' }] }, sessionId);
    try {
      await upload([prj]); await hasText('Server 写入需核对'); await idle(); await assertDraft('UNKNOWN-RETAINS-DRAFT');
      assert.equal(uploads(), 5); assert.equal((await read()).version, 6);
      const aggregateWrites = () => requests.filter(r => r.method === 'PUT' && r.path === `/api/v1/quotes/${id}`).length;
      const writesBefore = aggregateWrites();
      // The save control now names the blocked state. Exercise it even when disabled.
      assert.ok(await evaluate(`(()=>{const buttons=[...document.querySelectorAll('button')].filter(b=>b.textContent.trim()==='待核对');
        buttons.forEach(b=>b.click());return buttons.length>0})()`));
      await assertDraft('UNKNOWN-RETAINS-DRAFT');
      assert.equal((await read()).version, 6);
      assert.equal(aggregateWrites(), writesBefore, 'explicit save cannot send an aggregate mutation while upload outcome is unknown');
    } finally { await command('Fetch.disable', {}, sessionId); }
    // Existing explicit discard/re-read, never an automatic POST retry.
    const reread = async expected => {
      await click('重试');
      await until(() => evaluate(`document.readyState==='complete' && !document.body.innerText.includes('Server 写入需核对')`), 'explicit Server re-read settled');
      await hasText(`Server 报价 · v${expected}`); await filesTab();
    };
    await reread(6);
    await labelInput('款式名称', 'ACKNOWLEDGED-UPLOAD-DRAFT');
    await command('Fetch.enable', { patterns: [{ urlPattern: `*/api/v1/quotes/${id}/revisions/*/attachments`, requestStage: 'Request' }] }, sessionId);
    try {
      await upload([prj]); await hasText('附件列表读取未完成'); await idle(); await assertDraft('ACKNOWLEDGED-UPLOAD-DRAFT');
      assert.equal((await read()).version, 7);
      assert.equal((await read()).quote.revisions[0].fileAttachmentIds.length, 3);
      assert.equal(uploads(), 6, 'acknowledged upload is never automatically repeated after its list read fails');
    } finally { await command('Fetch.disable', {}, sessionId); }
    await reread(7); await hasText(`synthetic-pattern-${width}.prj`);
    await noBlock(); await isolated();
    assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'), true, 'no page overflow');
  });
}
