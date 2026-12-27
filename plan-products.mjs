// Keep one quantity per BOM product even when the visible project or query changes.
export function mountPlanProducts(
  form,
  { catalog, resolveSite, selectedDays, esc, fmt },
) {
  const project = form.elements.project;
  const list = form.querySelector("[data-plan-list]");
  const search = form.querySelector("[data-plan-search]");
  const review = form.querySelector("[data-plan-review]");
  const summary = form.querySelector("[data-plan-summary]");
  const count = form.querySelector("[data-plan-count]");
  const error = form.querySelector(".error");
  const products = catalog.products;
  let reviewing = false;

  list.innerHTML =
    products
      .map((prod, i) => {
        const site = resolveSite(prod);
        const info = [prod.sku, prod.customer_code].filter(Boolean).join(" · ");
        return `<label class="plan-product-row" hidden>
      <span><b>${esc(prod.product_name)}</b>
      <small class="mono">${esc(info)}</small>
      <small><span data-project-label hidden>${esc(prod.project)} · </span>${esc(site || "仓库未关联")} · BOM ${prod.bom.length} 项</small></span>
      <input class="tone-input" data-plan-qty="${i}" name="qty${i}" type="text" inputmode="numeric"
        autocomplete="off" placeholder="—" aria-label="${esc(prod.product_name + " " + info)} 计划数量">
    </label>`;
      })
      .join("") +
    '<div class="empty" data-plan-empty hidden>没有匹配的产品</div>';
  const inputs = [...list.querySelectorAll("[data-plan-qty]")];
  const terms = products.map((p) =>
    [p.product_name, p.sku, p.customer_code].join(" ").toLowerCase(),
  );
  const filled = () => inputs.filter((input) => input.value.trim());
  const valid = (input) =>
    /^\d+$/.test(input.value.trim()) &&
    Number(input.value) >= 1 &&
    Number(input.value) <= 10000000;
  const productOf = (input) => products[Number(input.dataset.planQty)];

  function update() {
    const chosen = filled();
    const days = selectedDays();
    const invalid = chosen.filter((input) => !valid(input));
    const total = chosen.reduce(
      (sum, input) => sum + (valid(input) ? Number(input.value) : 0),
      0,
    );
    const size = chosen.length * days.length;
    const projects = new Set(chosen.map((input) => productOf(input).project));
    review.textContent = reviewing ? "返回项目" : `已填产品 (${chosen.length})`;
    review.disabled = !reviewing && !chosen.length;
    const message = invalid.length
      ? `${invalid.length} 项数量有误`
      : !days.length
        ? "请选择开工日"
        : !chosen.length
          ? "填写需要排产的产品，留空跳过"
          : `${projects.size} 个项目 · ${chosen.length} 种产品 × ${days.length} 天 · ${size} 张计划`;
    summary.innerHTML = `<span>${message}</span><strong>${invalid.length ? "请输入 1 至 10000000 的整数" : "合计 " + fmt(total * days.length) + " 件"}</strong>`;
    form.querySelector("[data-plan-dates]").textContent =
      days.length > 1
        ? "每天按所填数量排产 · " +
          days.map((d) => d.replaceAll("-", "/")).join("、")
        : "";
    form.querySelector("[data-qty-heading]").textContent =
      days.length > 1 ? "每天数量（件）" : "计划数量（件）";
    error.textContent =
      size > 200 ? "一次最多保存 200 张计划，请减少产品或日期。" : "";
  }

  function filter() {
    const query = search.value.trim().toLowerCase().split(/\s+/);
    let visible = 0;
    inputs.forEach((input, i) => {
      const row = input.closest("label");
      const match = reviewing
        ? Boolean(input.value.trim())
        : products[i].project === project.value;
      row.hidden = !match || !query.every((term) => terms[i].includes(term));
      row.querySelector("[data-project-label]").hidden = !reviewing;
      if (!row.hidden) visible++;
    });
    count.textContent = `产品（${visible}）`;
    list.querySelector("[data-plan-empty]").hidden = visible > 0;
    list.scrollTop = 0;
    update();
  }

  function setReview(active) {
    reviewing = active;
    search.value = "";
    review.setAttribute("aria-pressed", String(active));
    filter();
  }
  review.onclick = () => setReview(!reviewing);
  project.onchange = () => setReview(false);
  search.oninput = filter;
  form.elements.startDate.addEventListener("input", update);
  form.oninput = (e) => {
    if (!e.target.hasAttribute("data-plan-qty")) return;
    const input = e.target;
    input
      .closest("label")
      .classList.toggle("has-qty", Boolean(input.value.trim()));
    input.setAttribute(
      "aria-invalid",
      String(!!input.value.trim() && !valid(input)),
    );
    update();
  };
  form.addEventListener("keydown", (e) => {
    if (e.isComposing || e.ctrlKey || e.metaKey || e.key !== "Enter") return;
    if (e.target !== search && !list.contains(e.target)) return;
    e.preventDefault();
    const visible = inputs.filter((input) => !input.closest("label").hidden);
    const next = visible[visible.indexOf(e.target) + (e.shiftKey ? -1 : 1)];
    if (next) {
      next.focus();
      next.select();
    } else if (e.target !== search) form.querySelector(".primary").focus();
  });
  filter();

  return function collect() {
    const chosen = filled();
    const days = selectedDays();
    if (!chosen.length) throw Error("请至少填写一个产品的计划数量");
    if (!days.length) throw Error("请至少选择一个开工日");
    if (chosen.length * days.length > 200)
      throw Error("一次最多保存 200 张计划");
    const bad = chosen.find((input) => !valid(input));
    if (bad) {
      setReview(true);
      bad.focus();
      throw Error("计划数量应为 1 至 10000000 的整数");
    }
    return days.flatMap((startDate) =>
      chosen.map((input) => {
        const p = productOf(input);
        return {
          project: p.project,
          productName: p.product_name,
          sku: p.sku,
          customerCode: p.customer_code,
          site: resolveSite(p),
          qty: Number(input.value),
          startDate,
        };
      }),
    );
  };
}
