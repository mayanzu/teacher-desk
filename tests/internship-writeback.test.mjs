import test from 'node:test';
import assert from 'node:assert/strict';
import { submitInternshipGrades, submitInternshipReview } from '../server/jwxt/internship-logs.mjs';

function fakeSession(responseText = '1') {
  const calls = [];
  return {
    base: 'https://jwxt.example',
    calls,
    async postForm(path, data, init) {
      calls.push({ path, data, init });
      return { status: 200, text: responseText };
    },
  };
}

test('周总结写回使用原版 SUBMIT 接口和双重编码评语', async () => {
  const session = fakeSession();
  const result = await submitInternshipReview(session, {
    type: 'weekly',
    id: 'week-1',
    score: 82,
    comment: '内容具体，继续补反思。',
  });

  assert.equal(result.status, 'submitted');
  assert.equal(result.score, 82);
  assert.equal(session.calls.length, 1);
  assert.equal(session.calls[0].path, '/ahsljw/zysx_sxzzjAction.do?hidOption=SUBMIT');
  assert.equal(session.calls[0].data.pjfs, '82');
  assert.equal(session.calls[0].data.id, 'week-1');
  assert.equal(decodeURIComponent(decodeURIComponent(session.calls[0].data.pjnr)), '内容具体，继续补反思。');
});

test('月总结写回使用月总结 action', async () => {
  const session = fakeSession();
  await submitInternshipReview(session, {
    type: 'monthly',
    id: 'month-1',
    score: 90,
    comment: '月总结完整。',
  });
  assert.equal(session.calls[0].path, '/ahsljw/zysx_sxyzjAction.do?hidOption=SUBMIT');
});

test('写回分数低于 80、没有评语或实习日志时拒绝提交', async () => {
  await assert.rejects(
    submitInternshipReview(fakeSession(), { type: 'weekly', id: 'week-1', score: 79, comment: '评语' }),
    /80/,
  );
  await assert.rejects(
    submitInternshipReview(fakeSession(), { type: 'weekly', id: 'week-1', score: 80, comment: '  ' }),
    /评语为空/,
  );
  await assert.rejects(
    submitInternshipReview(fakeSession(), { type: 'daily', id: 'day-1', score: 80, comment: '评语' }),
    /暂不支持/,
  );
});

test('原版返回非 1 时视为写回失败', async () => {
  await assert.rejects(
    submitInternshipReview(fakeSession('0'), { type: 'weekly', id: 'week-1', score: 80, comment: '评语' }),
    /原版评阅提交失败/,
  );
});

test('批量写回逐条提交，并跳过正文失败或不足 80 分的记录', async () => {
  const session = fakeSession();
  const result = await submitInternshipGrades(session, [
    { type: 'weekly', id: 'ok', score: 82, comment: '内容具体。' },
    { type: 'weekly', id: 'low', score: 60, comment: '缺材料。' },
    { type: 'weekly', id: 'broken', score: null, comment: '正文读取失败', error: 'timeout' },
    { type: 'daily', id: 'daily', score: 85, comment: '日志。' },
  ]);
  assert.equal(result.submitted, 1);
  assert.equal(result.failed, 0);
  assert.equal(result.skipped, 3);
  assert.equal(session.calls.length, 1);
  assert.equal(result.results[0].status, 'submitted');
});
