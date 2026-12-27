export const kinds = ["正式订单", "月度预测", "周滚动计划", "每日要货"];
export const demandSources = ["SRM", "邮件"];

function ensure(ok, msg) {
  if (!ok) throw Error(msg);
}

const word = (v, label = "文字") => {
  ensure(
    typeof v === "string" && v.trim() && v.length <= 80,
    label + "必填，最多 80 字",
  );
  return v.trim();
};

const optWord = (v, max = 120) => {
  if (v == null || v === "") return "";
  ensure(typeof v === "string" && v.trim().length <= max, "字段过长");
  return v.trim();
};

function num(v, min = 1, max = 1e7) {
  ensure(
    Number.isInteger(v) && v >= min && v <= max,
    "请输入 " + min + " 到 " + max + " 之间的整数",
  );
  return v;
}

function isoDate(v) {
  ensure(
    typeof v === "string" &&
      /^\d{4}-\d\d-\d\d$/.test(v) &&
      isFinite(Date.parse(v)) &&
      new Date(v).toISOString().startsWith(v),
    "日期无效",
  );
  return v;
}

function isoWeekInfo(ms) {
  const d = new Date(ms);
  const dayNum = (d.getUTCDay() + 6) % 7;
  const thu = new Date(ms + (3 - dayNum) * 86400000);
  const year = thu.getUTCFullYear();
  const jan4 = Date.UTC(year, 0, 4);
  const jan4Day = (new Date(jan4).getUTCDay() + 6) % 7;
  const week1Mon = jan4 - jan4Day * 86400000;
  const week = Math.floor((ms - dayNum * 86400000 - week1Mon) / 604800000) + 1;
  return { year, week };
}

export function isoWeekPeriod(ms) {
  const { year, week } = isoWeekInfo(ms);
  return `${year}-W${String(week).padStart(2, "0")}`;
}

export function demandTier(kind) {
  return [kinds[1], kinds[0], kinds[2], kinds[3]].indexOf(kind);
}

export function validateKindPeriod(kind, parsed) {
  if (kind === kinds[1])
    ensure(parsed.granularity === "month", "月度预测期间须为 YYYY-MM 月份格式");
  else if (kind === kinds[2])
    ensure(
      parsed.granularity === "week",
      "周滚动计划期间须为 YYYY-Www 周次格式",
    );
  else if (kind === kinds[3])
    ensure(
      parsed.granularity === "day",
      "每日要货期间须为 YYYY-MM-DD 日期格式",
    );
  else
    ensure(
      parsed.granularity === "day" || parsed.granularity === "month",
      "正式订单期间应为 YYYY-MM-DD 或 YYYY-MM",
    );
}

export function parsePeriod(raw) {
  const v = word(String(raw ?? ""), "期间");
  if (/^\d{4}-\d\d-\d\d$/.test(v)) {
    isoDate(v);
    return { granularity: "day", rawPeriod: v, period: v, periodEnd: v };
  }
  if (/^\d{4}-\d\d$/.test(v)) {
    const [y, m] = v.split("-").map(Number);
    ensure(m >= 1 && m <= 12, "月份无效：" + v);
    const start = `${v}-01`;
    const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    return {
      granularity: "month",
      rawPeriod: v,
      period: start,
      periodEnd: end,
    };
  }
  const weekMatch = /^(\d{4})-[Ww](\d{2})$/.exec(v);
  if (weekMatch) {
    const year = Number(weekMatch[1]),
      week = Number(weekMatch[2]);
    ensure(week >= 1 && week <= 53, "周次无效：" + v);
    const jan4 = Date.UTC(year, 0, 4);
    const jan4Day = (new Date(jan4).getUTCDay() + 6) % 7;
    const monMs = jan4 - jan4Day * 86400000 + (week - 1) * 7 * 86400000;
    const check = isoWeekInfo(monMs);
    ensure(check.year === year && check.week === week, "周次无效：" + v);
    const period = new Date(monMs).toISOString().slice(0, 10);
    const periodEnd = new Date(monMs + 6 * 86400000).toISOString().slice(0, 10);
    return {
      granularity: "week",
      rawPeriod: `${year}-W${String(week).padStart(2, "0")}`,
      period,
      periodEnd,
    };
  }
  throw Error("期间格式应为 YYYY-MM-DD、YYYY-MM 或 YYYY-Www");
}

export function normalizeOrder(o) {
  const parsed = parsePeriod(o.rawPeriod || o.period);
  return {
    ...o,
    project: o.project || "",
    customerInfoId: o.customerInfoId || "",
    customerSite: o.customerSite || "",
    dest: o.dest || "",
    poLine: o.poLine || (o.kind === kinds[0] ? o.id : ""),
    unit: o.unit || "件",
    granularity: o.granularity || parsed.granularity,
    rawPeriod: o.rawPeriod || parsed.rawPeriod,
    period: o.period || parsed.period,
    periodEnd: o.periodEnd || parsed.periodEnd,
    source: o.source || "SRM",
    rev: Number.isInteger(o.rev) ? o.rev : 1,
    receivedAt: o.receivedAt || "",
    status: o.status || "生效中",
    cancelReason: o.cancelReason || "",
    pendingChange: o.pendingChange || null,
  };
}

export function ensureDemandCollections(s) {
  s.orders ??= [];
  s.batches ??= [];
  s.demandRevisions ??= [];
  s.partMappings ??= [];
  s.demandOffsets ??= [];
  s.customerInfos ??= [];
  return s;
}

export function matchMappings(s, o, atDate = o.period) {
  const list = (s.partMappings || []).filter(
    (m) =>
      (m.customer === o.customer || m.customer === "*") &&
      m.part === o.part &&
      (!m.customerSite || !o.customerSite || m.customerSite === o.customerSite),
  );
  return list
    .map((m) => {
      const inWindow =
        (!m.effectiveFrom || atDate >= m.effectiveFrom) &&
        (!m.effectiveTo || atDate <= m.effectiveTo);
      return {
        ...m,
        inWindow,
        deliverable: Boolean(m.canDeliver) && inWindow,
      };
    })
    .sort((a, b) => {
      if (a.deliverable !== b.deliverable) return a.deliverable ? -1 : 1;
      const aExact = a.customer === o.customer ? 1 : 0;
      const bExact = b.customer === o.customer ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
      const aSite = a.customerSite && a.customerSite === o.customerSite ? 1 : 0;
      const bSite = b.customerSite && b.customerSite === o.customerSite ? 1 : 0;
      if (aSite !== bSite) return bSite - aSite;
      return (a.priority || 1) - (b.priority || 1);
    });
}

function compositeKey(customer, customerSite, kind, part, rawPeriod) {
  return JSON.stringify([customer, customerSite || "", kind, part, rawPeriod]);
}

function isCompositeKind(kind) {
  return kind === kinds[1] || kind === kinds[2];
}

function batchStats(s, orderId) {
  let batchQty = 0,
    sentQty = 0;
  for (const b of s.batches) {
    if (b.po !== orderId) continue;
    batchQty += b.qty;
    sentQty += b.sent;
  }
  return { batchQty, sentQty };
}

function assessDownstreamImpact(s, order, nextQty, isCancel) {
  const { batchQty, sentQty } = batchStats(s, order.id);
  const conflicts = [];
  if (nextQty < sentQty)
    conflicts.push(`新数量(${nextQty})低于已发货数量(${sentQty})`);
  else if (nextQty < batchQty)
    conflicts.push(`新数量(${nextQty})低于已分批数量(${batchQty})`);
  if (isCancel && sentQty > 0)
    conflicts.push(`已有在途/已发货(${sentQty})，取消前需线下核实`);

  const mappings = matchMappings(s, order);
  const relatedPlans = (s.plans || []).filter(
    (p) =>
      !p.cancelledAt && p.done < p.qty &&
      mappings.some((m) => m.site === p.site && m.sku === p.sku),
  );
  const longLeadCount = relatedPlans.reduce((count, p) => {
    const item = (s.items || []).find(
      (i) => i.site === p.site && i.sku === p.sku,
    );
    if (!item) return count;
    return (
      count +
      (item.bom || []).filter((m) => {
        const mat = (s.items || []).find(
          (x) => x.site === p.site && x.sku === m.sku,
        );
        return mat && mat.lead > 90;
      }).length
    );
  }, 0);

  return {
    batchQty,
    sentQty,
    conflicts,
    relatedPlanCount: relatedPlans.length,
    longLeadCount,
  };
}

function nextRevisionId(s, now) {
  const prefix = "DR-" + now.slice(2, 10).replaceAll("-", "") + "-";
  let maxSeq = Number(s.revSeq) || 0;
  for (const r of s.demandRevisions || []) {
    const m = /^DR-\d{6}-(\d+)$/.exec(String(r?.id || ""));
    if (m) maxSeq = Math.max(maxSeq, Number(m[1]));
  }
  const next = maxSeq + 1;
  s.revSeq = next;
  return prefix + String(next).padStart(3, "0");
}

function pushRevision(s, entry) {
  s.demandRevisions.unshift(entry);
  if (s.demandRevisions.length > 100) s.demandRevisions.length = 100;
}

export function applyDemandAction(s, a, user) {
  ensureDemandCollections(s);
  const now = new Date().toISOString();

  switch (a.type) {
    case "order": {
      ensure(
        Array.isArray(a.rows) && a.rows.length && a.rows.length <= 500,
        "每批支持 1–500 条需求",
      );
      const revLines = [];
      for (const r of a.rows) {
        ensure(kinds.includes(r.kind), "未知需求类型");
        const id = word(r.id, "需求编号");
        ensure(!s.orders.some((x) => x.id === id), "编号重复 " + id);
        const parsed = parsePeriod(r.rawPeriod || r.period);
        validateKindPeriod(r.kind, parsed);
        let customer,
          project,
          customerSite,
          part,
          dest,
          customerInfoId = "",
          defaultSource = demandSources[0];
        if (r.customerInfoId) {
          const info = s.customerInfos.find((c) => c.id === r.customerInfoId);
          ensure(info, "所选客户信息不存在，请先维护客户信息");
          customer = info.customer;
          project = info.project || "";
          customerSite = info.customerSite || "";
          part = info.part;
          dest = optWord(r.dest) || info.dest || "";
          customerInfoId = info.id;
          defaultSource = info.defaultSource || demandSources[0];
        } else {
          customer = word(r.customer, "客户");
          project = optWord(r.project, 80);
          customerSite = optWord(r.customerSite);
          part = word(r.part, "客户件号");
          dest = optWord(r.dest);
        }
        if (isCompositeKind(r.kind)) {
          const ck = compositeKey(
            customer,
            customerSite,
            r.kind,
            part,
            parsed.rawPeriod,
          );
          const dup = s.orders
            .map(normalizeOrder)
            .find(
              (x) =>
                x.status !== "已取消" &&
                compositeKey(
                  x.customer,
                  x.customerSite,
                  x.kind,
                  x.part,
                  x.rawPeriod,
                ) === ck,
            );
          ensure(
            !dup,
            `已存在同客户、件号与期间的${r.kind}（${dup?.id}），请在原记录中变更`,
          );
        }
        const source = r.source || defaultSource;
        ensure(
          demandSources.includes(source),
          "未知需求来源（仅支持 SRM、邮件）",
        );
        const qty = num(r.qty);
        s.orders.unshift({
          id,
          kind: r.kind,
          part,
          customer,
          project,
          customerInfoId,
          customerSite,
          dest,
          poLine: optWord(r.poLine, 80) || (r.kind === kinds[0] ? id : ""),
          unit: optWord(r.unit, 20) || "件",
          qty,
          ...parsed,
          owner: word(r.owner, "负责人"),
          source,
          rev: 1,
          receivedAt: now,
          status: "生效中",
          cancelReason: "",
          pendingChange: null,
        });
        revLines.push({
          orderId: id,
          part,
          rawPeriod: parsed.rawPeriod,
          prevQty: null,
          nextQty: qty,
          action: "新增",
          applied: true,
        });
      }
      const revId = nextRevisionId(s, now);
      pushRevision(s, {
        id: revId,
        time: now,
        user: user.name,
        source: a.rows[0]?.source || demandSources[0],
        ref: optWord(a.ref) || "人工录入",
        mode: "manual",
        scope: null,
        state: "已生效",
        summary: { added: revLines.length },
        lines: revLines,
      });
      return a.rows.map((r) => r.id).join("、");
    }

    case "reviseDemand": {
      const idx = s.orders.findIndex((o) => o.id === a.id);
      ensure(idx >= 0, "需求不存在");
      const current = normalizeOrder(s.orders[idx]);
      ensure(!current.pendingChange, "该需求有待确认变更，请先确认或驳回");
      const source =
        a.source ||
        (demandSources.includes(current.source)
          ? current.source
          : demandSources[0]);
      ensure(
        demandSources.includes(source),
        "未知需求来源（仅支持 SRM、邮件）",
      );
      const cleanRef = word(a.ref, "变更依据");
      const isCancel = Boolean(a.cancel);
      const nextQty = isCancel ? 0 : num(a.qty, 0);
      const parsed = parsePeriod(a.rawPeriod || current.rawPeriod);
      validateKindPeriod(current.kind, parsed);
      const customerSite =
        a.customerSite !== undefined
          ? optWord(a.customerSite)
          : current.customerSite;
      const dest = a.dest !== undefined ? optWord(a.dest) : current.dest;

      if (!isCancel && isCompositeKind(current.kind)) {
        const ck = compositeKey(
          current.customer,
          customerSite,
          current.kind,
          current.part,
          parsed.rawPeriod,
        );
        const dup = s.orders
          .map(normalizeOrder)
          .find(
            (x) =>
              x.id !== current.id &&
              x.status !== "已取消" &&
              compositeKey(
                x.customer,
                x.customerSite,
                x.kind,
                x.part,
                x.rawPeriod,
              ) === ck,
          );
        ensure(!dup, `已存在同客户、件号与期间的${current.kind}（${dup?.id}）`);
      }

      let action = "不变";
      if (isCancel) action = current.status === "已取消" ? "不变" : "取消";
      else if (nextQty === 0 && current.qty > 0) action = "清零";
      else if (nextQty > current.qty) action = "增量";
      else if (nextQty < current.qty) action = "减量";
      else if (
        current.period !== parsed.period ||
        current.rawPeriod !== parsed.rawPeriod ||
        current.dest !== dest ||
        current.customerSite !== customerSite ||
        current.status === "已取消"
      )
        action = "调整";

      ensure(action !== "不变", "变更内容与当前有效需求一致");
      const impact = assessDownstreamImpact(s, current, nextQty, isCancel);
      const revId = nextRevisionId(s, now);

      if (impact.conflicts.length > 0) {
        current.status = "待确认变更";
        current.receivedAt = now;
        current.pendingChange = {
          revId,
          qty: nextQty,
          period: parsed.period,
          rawPeriod: parsed.rawPeriod,
          periodEnd: parsed.periodEnd,
          dest,
          customerSite,
          part: current.part,
          owner: current.owner,
          op: isCancel ? "取消" : nextQty === 0 ? "清零" : "修改",
          conflicts: impact.conflicts,
        };
        s.orders[idx] = current;
        pushRevision(s, {
          id: revId,
          time: now,
          user: user.name,
          source,
          ref: cleanRef,
          mode: "manual",
          scope: null,
          state: "待确认",
          summary: { conflicts: 1 },
          lines: [
            {
              orderId: current.id,
              part: current.part,
              rawPeriod: parsed.rawPeriod,
              prevQty: current.qty,
              nextQty,
              action,
              conflict: impact.conflicts.join("；"),
              applied: false,
            },
          ],
        });
        return `${current.id} · 已暂存待确认变更（${impact.conflicts.join("；")}）`;
      }

      s.orders[idx] = {
        ...current,
        customerSite,
        dest,
        qty: nextQty,
        granularity: parsed.granularity,
        rawPeriod: parsed.rawPeriod,
        period: parsed.period,
        periodEnd: parsed.periodEnd,
        source,
        rev: current.rev + 1,
        receivedAt: now,
        status: isCancel ? "已取消" : "生效中",
        cancelReason: isCancel ? cleanRef : "",
        pendingChange: null,
      };
      pushRevision(s, {
        id: revId,
        time: now,
        user: user.name,
        source,
        ref: cleanRef,
        mode: "manual",
        scope: null,
        state: "已生效",
        summary: { changed: 1 },
        lines: [
          {
            orderId: current.id,
            part: current.part,
            rawPeriod: parsed.rawPeriod,
            prevQty: current.qty,
            nextQty,
            action,
            applied: true,
          },
        ],
      });
      return `${current.id} · ${action}（${cleanRef}）`;
    }

    case "confirmDemand": {
      const idx = s.orders.findIndex((o) => o.id === a.id);
      ensure(idx >= 0, "需求不存在");
      const o = normalizeOrder(s.orders[idx]);
      ensure(o.pendingChange, "该需求当前没有待确认变更");
      const pending = o.pendingChange;
      const decision = a.decision;
      ensure(decision === "apply" || decision === "reject", "请选择处理方式");
      const reason = optWord(a.note) || "跟单确认";

      if (decision === "apply") {
        const { batchQty, sentQty } = batchStats(s, o.id);
        ensure(
          pending.qty >= sentQty,
          `新数量(${pending.qty})低于已发货(${sentQty})，无法直接生效`,
        );
        ensure(
          pending.qty >= batchQty,
          `新数量(${pending.qty})低于已分批(${batchQty})，请先调整或取消未发批次`,
        );
        const isCancel = pending.op === "取消";
        s.orders[idx] = {
          ...o,
          qty: pending.qty,
          period: pending.period,
          rawPeriod: pending.rawPeriod,
          periodEnd: pending.periodEnd,
          dest: pending.dest ?? o.dest,
          customerSite: pending.customerSite ?? o.customerSite,
          part: pending.part || o.part,
          owner: pending.owner || o.owner,
          rev: o.rev + 1,
          status: isCancel ? "已取消" : "生效中",
          cancelReason: isCancel ? reason : "",
          pendingChange: null,
        };
      } else {
        s.orders[idx] = {
          ...o,
          status: o.qty === 0 && o.cancelReason ? "已取消" : "生效中",
          pendingChange: null,
        };
      }

      const rev = s.demandRevisions.find((r) => r.id === pending.revId);
      if (rev) {
        const line = rev.lines.find((l) => l.orderId === o.id);
        if (line) {
          line.applied = decision === "apply";
          line.conflict = decision === "apply" ? "" : "已驳回：" + reason;
        }
        const hasPending = s.orders.some(
          (x) => x.pendingChange?.revId === rev.id,
        );
        if (!hasPending)
          rev.state = rev.lines.some((l) => l.applied) ? "已生效" : "已驳回";
      }
      return `${o.id} · ${decision === "apply" ? "确认变更生效" : "已驳回新版"}（${reason}）`;
    }

    case "customerInfo": {
      const op = a.op || "save";
      if (op === "remove") {
        const idx = s.customerInfos.findIndex((c) => c.id === a.id);
        ensure(idx >= 0, "客户信息不存在");
        const [removed] = s.customerInfos.splice(idx, 1);
        return `移除客户信息 ${removed.customer} · ${removed.part}`;
      }
      const id = word(a.id, "客户信息编号");
      const customer = word(a.customer, "客户名称");
      const project = optWord(a.project, 80);
      const customerSite = optWord(a.customerSite);
      const part = word(a.part, "客户件号");
      const dest = optWord(a.dest);
      const defaultSource = a.defaultSource || demandSources[0];
      ensure(
        demandSources.includes(defaultSource),
        "未知需求来源（仅支持 SRM、邮件）",
      );
      const dup = s.customerInfos.find(
        (c) =>
          c.id !== id &&
          c.customer === customer &&
          (c.project || "") === project &&
          (c.customerSite || "") === customerSite &&
          c.part === part,
      );
      ensure(!dup, `已存在相同的客户件号档案（${dup?.id}）`);
      const record = {
        id,
        customer,
        project,
        customerSite,
        part,
        dest,
        defaultSource,
        note: optWord(a.note, 160),
      };
      const idx = s.customerInfos.findIndex((c) => c.id === id);
      if (idx >= 0) s.customerInfos[idx] = record;
      else s.customerInfos.unshift(record);
      return `${customer}${project ? " · " + project : ""} · ${part}`;
    }

    case "partMapping": {
      const op = a.op || "save";
      if (op === "remove") {
        const idx = s.partMappings.findIndex((m) => m.id === a.id);
        ensure(idx >= 0, "件号映射不存在");
        const [removed] = s.partMappings.splice(idx, 1);
        return `移除映射 ${removed.part} → ${removed.sku}`;
      }
      const id = word(a.id, "映射编号");
      const customer = word(a.customer, "客户");
      const part = word(a.part, "客户件号");
      const site = word(a.site, "仓库");
      const sku = word(a.sku, "内部编码");
      ensure(
        s.items.some((i) => i.site === site && i.sku === sku),
        "仓库中没有该编码 " + sku,
      );
      const effectiveFrom = a.effectiveFrom ? isoDate(a.effectiveFrom) : "";
      const effectiveTo = a.effectiveTo ? isoDate(a.effectiveTo) : "";
      ensure(
        !effectiveFrom || !effectiveTo || effectiveFrom <= effectiveTo,
        "失效日期不能早于生效日期",
      );
      const record = {
        id,
        customer,
        part,
        customerSite: optWord(a.customerSite),
        site,
        sku,
        scheme: word(a.scheme, "工程方案"),
        priority: num(a.priority ?? 1, 1, 99),
        canProduce: Boolean(a.canProduce),
        canDeliver: Boolean(a.canDeliver),
        effectiveFrom,
        effectiveTo,
        approvalRef: optWord(a.approvalRef, 80),
        note: optWord(a.note, 160),
      };
      const idx = s.partMappings.findIndex((m) => m.id === id);
      if (idx >= 0) s.partMappings[idx] = record;
      else s.partMappings.unshift(record);
      return `${part} → ${site} / ${sku}（${record.scheme}）`;
    }

    case "offsetDemand": {
      const op = a.op || "link";
      if (op === "unlink") {
        const idx = s.demandOffsets.findIndex((x) => x.id === a.id);
        ensure(idx >= 0, "冲抵记录不存在");
        const [removed] = s.demandOffsets.splice(idx, 1);
        return `解除冲抵 ${removed.parentId} ← ${removed.childId}`;
      }
      const parentRaw = s.orders.find((o) => o.id === a.parentId);
      const childRaw = s.orders.find((o) => o.id === a.childId);
      ensure(parentRaw && childRaw, "关联需求不存在");
      ensure(parentRaw.id !== childRaw.id, "不能关联自身");
      const parent = normalizeOrder(parentRaw),
        child = normalizeOrder(childRaw);
      ensure(
        parent.status !== "已取消" && child.status !== "已取消",
        "已取消需求不能建立冲抵",
      );
      ensure(
        parent.customer === child.customer && parent.part === child.part,
        "仅同客户且同客户件号的需求允许建立冲抵",
      );
      ensure(
        demandTier(parent.kind) <= demandTier(child.kind),
        "冲抵方向有误：仅允许上级需求（如月度预测）冲抵同级或下级需求（如正式订单）",
      );
      const id = word(a.id, "冲抵编号");
      ensure(!s.demandOffsets.some((x) => x.id === id), "冲抵编号重复 " + id);

      // Prevent cycles (child cannot be an ancestor of parent).
      const visited = new Set();
      const hasPath = (fromId, targetId) => {
        if (fromId === targetId) return true;
        if (visited.has(fromId)) return false;
        visited.add(fromId);
        return s.demandOffsets
          .filter((x) => x.childId === fromId)
          .some((x) => hasPath(x.parentId, targetId));
      };
      ensure(!hasPath(parent.id, child.id), "冲抵关系存在循环");

      const parentUsed = s.demandOffsets
        .filter((x) => x.parentId === parent.id)
        .reduce((n, x) => n + x.qty, 0);
      const childUsed = s.demandOffsets
        .filter((x) => x.childId === child.id)
        .reduce((n, x) => n + x.qty, 0);
      const qty = num(a.qty);
      ensure(
        qty <= parent.qty - parentUsed,
        `超出上级剩余可冲抵量（最多 ${Math.max(0, parent.qty - parentUsed)} 件）`,
      );
      ensure(
        qty <= child.qty - childUsed,
        `超出下级可绑定数量（最多 ${Math.max(0, child.qty - childUsed)} 件）`,
      );

      s.demandOffsets.unshift({
        id,
        parentId: parent.id,
        childId: child.id,
        qty,
        confirmedBy: user.name,
        confirmedAt: now,
        note: optWord(a.note, 160),
      });
      return `${parent.id} 冲抵 ${child.id} · ${qty} 件`;
    }

    case "reviseBatch": {
      const idx = s.batches.findIndex((b) => b.id === a.id);
      ensure(idx >= 0, "交付批次不存在");
      const b = s.batches[idx];
      const o = s.orders.find((x) => x.id === b.po);
      ensure(o, "关联订单不存在");
      const qty = num(a.qty, 0);
      const ref = word(a.ref, "调整原因");
      if (qty === 0) {
        ensure(b.sent === 0, "已有发货记录，不能取消该批次");
        s.batches.splice(idx, 1);
        return `取消批次 ${b.id} · ${ref}`;
      }
      ensure(qty >= b.sent, `批次数量不能低于已发货数量（${b.sent}）`);
      if (qty > b.qty)
        ensure(
          o.status !== "已取消" && !o.pendingChange,
          "需求已取消或有待确认变更，不能增加批次数量",
        );
      const otherBatchesQty = s.batches
        .filter((x) => x.po === b.po && x.id !== b.id)
        .reduce((n, x) => n + x.qty, 0);
      ensure(
        (o.kind === kinds[0] && normalizeOrder(o).granularity === "month") ||
          otherBatchesQty + qty <= o.qty,
        `超过订单当前有效数量（最多 ${Math.max(0, o.qty - otherBatchesQty)} 件）`,
      );
      const prevQty = b.qty;
      b.qty = qty;
      if (a.when) {
        ensure(
          /^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d$/.test(a.when),
          "到货时间无效",
        );
        isoDate(a.when.slice(0, 10));
        b.when = a.when;
      }
      if (a.dest) b.dest = word(a.dest, "收货点");
      return `${b.id}：${prevQty} → ${qty} · ${ref}`;
    }

    default:
      throw Error("未知需求操作");
  }
}

export function analyzeDemands(s) {
  ensureDemandCollections(s);
  const offsetsOut = new Map(),
    offsetsIn = new Map();
  for (const x of s.demandOffsets) {
    offsetsOut.set(x.parentId, (offsetsOut.get(x.parentId) || 0) + x.qty);
    offsetsIn.set(x.childId, (offsetsIn.get(x.childId) || 0) + x.qty);
  }
  const batchSums = new Map();
  for (const b of s.batches) {
    const cur = batchSums.get(b.po) || { planned: 0, sent: 0, received: 0 };
    cur.planned += b.qty;
    cur.sent += b.sent;
    cur.received += b.received;
    batchSums.set(b.po, cur);
  }

  return s.orders.map((raw) => {
    const o = normalizeOrder(raw);
    const stats = batchSums.get(o.id) || { planned: 0, sent: 0, received: 0 };
    const allocated = stats.planned;
    const balance = o.status === "已取消" ? 0 : Math.max(0, o.qty - allocated);
    const offsetOut = offsetsOut.get(o.id) || 0;
    const offsetIn = offsetsIn.get(o.id) || 0;
    const netQty = o.status === "已取消" ? 0 : Math.max(0, o.qty - offsetOut);
    const offsetMismatch =
      o.status === "已取消"
        ? offsetIn + offsetOut
        : Math.max(0, offsetOut - o.qty, offsetIn - o.qty);
    const mappings = matchMappings(s, o);
    const deliverableMappings = mappings.filter((m) => m.deliverable);
    return {
      ...o,
      allocated,
      sentQty: stats.sent,
      receivedQty: stats.received,
      balance,
      extra:
        o.kind === kinds[0] &&
        o.granularity === "month" &&
        o.status !== "已取消"
          ? Math.max(0, allocated - o.qty)
          : 0,
      overAllocated: o.status !== "已取消" && allocated > o.qty,
      offsetOut,
      offsetIn,
      netQty,
      offsetMismatch,
      mappings,
      deliverableMappings,
    };
  });
}
