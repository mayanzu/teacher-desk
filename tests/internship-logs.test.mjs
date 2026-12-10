import test from 'node:test';
import assert from 'node:assert/strict';
import iconv from 'iconv-lite';
import {
  getInternshipLogs,
  htmlToText,
  parseCallArgs,
  parseRows,
  parseWeeklyReview,
} from '../server/jwxt/internship-logs.mjs';

test('解析原版周总结表格的隐藏字段和评阅状态', () => {
  const html = `
    <table><tbody>
      <tr id='tr0'>
        <td id='tr0_xh' name='xh'>2301010558</td>
        <td id='tr0_xm' name='xm'>姚顺轩</td>
        <td id='tr0_hidKey' name='hidKey'>99184179489620608031761</td>
        <td id='tr0_qymc' name='qymc'>上海南天电脑系统有限公司</td>
        <td id='tr0_gwmc' name='gwmc'>网络工程师</td>
        <td id='tr0_zbbt' name='zbbt'>交换机变更初次体验</td>
        <td id='tr0_tjsj' name='tjsj'>2026-11-17</td>
        <td id='tr0_sfpy' name='sfpy'>未评阅</td>
      </tr>
    </tbody></table>`;
  const rows = parseRows(html);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].xh, '2301010558');
  assert.equal(rows[0].hidKey, '99184179489620608031761');
  assert.equal(rows[0].zbbt, '交换机变更初次体验');
  assert.equal(rows[0].sfpy, '未评阅');
});

test('解析月总结 onclick 参数时不会截断标题里的逗号', () => {
  const action = "parent.viewMonthlySummary('27765179489587783945608','2301010558', '姚顺轩','2026-08','交换机初始化配置的学习,第二阶段', '%25E5%25AD%25A6','','', '90')";
  const args = parseCallArgs(action);
  assert.equal(args[0], '27765179489587783945608');
  assert.equal(args[4], '交换机初始化配置的学习,第二阶段');
  assert.equal(args.at(-1), '90');
});

test('把原版富文本正文转成可读纯文本', () => {
  const text = htmlToText('<p>1. 学习交换机开局</p><p>2. 参与设备核查<br>完成台账更新</p>');
  assert.match(text, /1\. 学习交换机开局/);
  assert.match(text, /2\. 参与设备核查\n完成台账更新/);
});

/** 原版周总结详情页片段：分数在 input#pjfs、评语在 textarea#pjnr。 */
function weeklyDetailPage(score = '82', comment = '内容具体，建议补充反思。') {
  return `<html><body><form>
    <textarea id="pjnr" name="pjnr" rows="5" maxlength="1000">${comment}</textarea>
    <input id="pjfs" name="pjfs" class="input" type="text" maxlength="5" value="${score}" />
  </form></body></html>`;
}

test('从周总结详情页解析分数和评语', () => {
  const review = parseWeeklyReview(weeklyDetailPage('82', '周志围绕交换机变更展开，内容与岗位结合较紧。'));
  assert.equal(review.score, 82);
  assert.equal(review.comment, '周志围绕交换机变更展开，内容与岗位结合较紧。');
});

test('周总结详情页没有分数或评语时返回 null', () => {
  const review = parseWeeklyReview('<html><body><input id="pjfs" value="" /><textarea id="pjnr"></textarea></body></html>');
  assert.equal(review.score, null);
  assert.equal(review.comment, null);
});

test('周总结评语里的 HTML 实体被还原', () => {
  const review = parseWeeklyReview(weeklyDetailPage('90', '态度端正 &amp; 实训服从安排'));
  assert.equal(review.comment, '态度端正 & 实训服从安排');
});

/** 周总结列表页：原版 onclick 只带记录 id，不带分数和评语。 */
const WEEKLY_LIST_HTML = `<table><tbody>
  <tr id='tr0'>
    <td id='tr0_xh' name='xh'>2301010558</td>
    <td id='tr0_xm' name='xm'>姚顺轩</td>
    <td id='tr0_hidKey' name='hidKey'>99184179489620608031761</td>
    <td id='tr0_zbbt' name='zbbt'>交换机变更初次体验</td>
    <td id='tr0_sxrq' name='sxrq'>2026-09-07 至 2026-09-13</td>
    <td id='tr0_tjsj' name='tjsj'>2026-11-17</td>
    <td id='tr0_sfpy' name='sfpy'>已评阅</td>
    <td id='tr0_pjsj' name='pjsj'>2026-11-18</td>
    <td id='tr0_ck' name='ck'><a onclick="parent.viewWeeklySummary('99184179489620608031761')">查看</a></td>
  </tr>
</tbody></table>`;

const EMPTY_LIST_HTML = '<table><tbody></tbody></table>';

/** 假 session：列表页走 request()（GBK），详情页走 text()（UTF-8）。 */
function fakeLogsSession({ detail } = {}) {
  const calls = [];
  return {
    base: 'https://jwxt.example',
    calls,
    async request(path) {
      calls.push(path);
      const tableId = new URL(path, 'https://jwxt.example').searchParams.get('tableId');
      const html = tableId === '6167159' ? WEEKLY_LIST_HTML : EMPTY_LIST_HTML;
      return { buffer: iconv.encode(html, 'gbk') };
    },
    async text(path) {
      calls.push(path);
      return { status: 200, url: path, text: typeof detail === 'function' ? detail(path) : weeklyDetailPage() };
    },
  };
}

test('列表请求回周总结详情页补齐分数和评语', async () => {
  const session = fakeLogsSession();
  const data = await getInternshipLogs(session, { term: '2026,0', includeReviewDetails: true });
  const weekly = data.items.find((item) => item.type === 'weekly');
  assert.equal(weekly.score, 82);
  assert.equal(weekly.comment, '内容具体，建议补充反思。');
  assert.equal(data.note, '');
  const detailCall = session.calls.find((path) => path.includes('reviewWeeklySummary.jsp'));
  assert.ok(detailCall, '应回详情页取分数');
  assert.match(detailCall, /id=99184179489620608031761/);
  assert.match(detailCall, /title=/);
});

test('不开启 includeReviewDetails 时不打详情页，周志分数保持为空', async () => {
  const session = fakeLogsSession();
  const data = await getInternshipLogs(session, { term: '2026,0' });
  const weekly = data.items.find((item) => item.type === 'weekly');
  assert.equal(weekly.score, null);
  assert.equal(weekly.comment, null);
  assert.equal(session.calls.filter((path) => path.includes('reviewWeeklySummary.jsp')).length, 0);
});

test('周总结详情页读取失败不影响列表其它记录，并提示可重试', async () => {
  const session = fakeLogsSession({
    detail: () => { throw Object.assign(new Error('教务系统响应超时'), { status: 504 }); },
  });
  const data = await getInternshipLogs(session, { term: '2026,0', includeReviewDetails: true });
  const weekly = data.items.find((item) => item.type === 'weekly');
  assert.equal(weekly.reviewed, true);
  assert.equal(weekly.score, null);
  assert.match(data.note, /未取到分数/);
});

test('周总结详情页遇到登录失效时整体报 401', async () => {
  const session = fakeLogsSession({
    detail: () => { throw Object.assign(new Error('登录已过期，请重新扫码'), { status: 401 }); },
  });
  await assert.rejects(
    getInternshipLogs(session, { term: '2026,0', includeReviewDetails: true }),
    { status: 401 },
  );
});
