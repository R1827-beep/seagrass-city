/**
 * msgAdmin —— 海草床留言板管理云函数
 * action=list  {pwd,page,pageSize}          分页倒序列表 + 文件临时 URL
 * action=delete{id,fileIds[]} {pwd}        删除记录 + 删除云存储文件
 * 密码从环境变量 ADMIN_PWD 读取（timingSafeEqual 比较）。
 * node-sdk 为管理员权限，不受数据库/存储安全规则限制。
 */
const tcb = require("@cloudbase/node-sdk");
const crypto = require("crypto");

const app = tcb.init({ env: process.env.TCB_ENV || process.env.SCF_NAMESPACE });
const db = app.database();
const MSG_COL = "messages";

function eq(a, b) {
  const x = Buffer.from(String(a ?? ""));
  const y = Buffer.from(String(b ?? ""));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

exports.main = async (event = {}) => {
  const { action, pwd, page = 1, pageSize = 10, id, fileIds = [] } = event;
  if (!process.env.ADMIN_PWD) return { ok: false, err: "服务端未配置 ADMIN_PWD" };
  if (!eq(pwd, process.env.ADMIN_PWD)) return { ok: false, err: "密码错误" };

  try {
    if (action === "list") {
      const p = Math.max(1, parseInt(page) || 1);
      const ps = Math.min(50, Math.max(1, parseInt(pageSize) || 10));
      const r = await db.collection(MSG_COL)
        .orderBy("time", "desc").skip((p - 1) * ps).limit(ps).get();
      const list = r.data || [];
      const ids = [...new Set(list.flatMap(x => x.fileIds || []))];
      const map = {};
      if (ids.length) {
        const t = await app.getTempFileURL({
          fileList: ids.map(f => ({ fileID: f, maxAge: 3600 }))
        });
        (t.fileList || []).forEach(i => { map[i.fileID] = i.tempFileURL; });
      }
      const c = await db.collection(MSG_COL).count();
      return {
        ok: true,
        total: c.total ?? (c.count ?? list.length),
        list: list.map(x => ({
          ...x,
          urls: (x.fileIds || []).map(f => map[f]).filter(Boolean)
        }))
      };
    }

    if (action === "delete") {
      if (!id) return { ok: false, err: "缺少 id" };
      await db.collection(MSG_COL).doc(id).remove();
      if (Array.isArray(fileIds) && fileIds.length) {
        await app.deleteFile({ fileList: fileIds });
      }
      return { ok: true };
    }

    return { ok: false, err: "未知操作" };
  } catch (e) {
    return { ok: false, err: e.message || String(e) };
  }
};
