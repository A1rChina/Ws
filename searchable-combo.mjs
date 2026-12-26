/**
 * Lightweight searchable combobox reusing `.combo*` styles from style.css.
 */
export function mountSearchableCombo(
  container,
  {
    items = [],
    value = "",
    placeholder = "输入关键词搜索",
    emptyText = "无匹配结果",
    ariaLabel = "搜索选择",
    maxRender = 60,
    onChange,
  },
) {
  let currentValue = value || "";
  let activeIndex = -1;
  let open = false;
  let composing = false;
  let filtered = [];

  const esc = (v) =>
    String(v ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
          c
        ],
    );

  const selectedItem = () => items.find((i) => i.value === currentValue) || null;

  container.className = "combo";
  container.innerHTML =
    '<div class="combo-wrap">' +
    `<input type="text" class="tone-input combo-input" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-label="${esc(ariaLabel)}" placeholder="${esc(placeholder)}">` +
    '<button type="button" class="combo-clear" aria-label="清除选择" hidden>×</button>' +
    "</div>" +
    '<div class="combo-list" role="listbox" hidden></div>';

  const input = container.querySelector(".combo-input");
  const clearBtn = container.querySelector(".combo-clear");
  const listEl = container.querySelector(".combo-list");

  const syncInputText = () => {
    const sel = selectedItem();
    input.value = sel ? sel.label : "";
    clearBtn.hidden = !currentValue;
  };

  const closeList = () => {
    open = false;
    activeIndex = -1;
    listEl.hidden = true;
    input.setAttribute("aria-expanded", "false");
    syncInputText();
  };

  const renderOptions = (query) => {
    const terms = String(query || "")
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    filtered = terms.length
      ? items.filter((item) => {
          const hay = (item.search || item.label || "").toLowerCase();
          return terms.every((t) => hay.includes(t));
        })
      : items;

    const shown = filtered.slice(0, maxRender);
    if (!shown.length) {
      listEl.innerHTML = `<div class="combo-empty">${esc(emptyText)}</div>`;
      activeIndex = -1;
      return;
    }
    if (activeIndex >= shown.length) activeIndex = 0;
    listEl.innerHTML =
      shown
        .map((item, idx) => {
          const cls = [
            "combo-opt",
            item.value === currentValue ? "is-selected" : "",
            idx === activeIndex ? "is-active" : "",
          ]
            .filter(Boolean)
            .join(" ");
          return (
            `<button type="button" class="${cls}" role="option" aria-selected="${item.value === currentValue}" data-combo-val="${esc(item.value)}">` +
            `<span class="combo-opt-main">${item.warn ? '<span class="combo-opt-warn">●</span>' : ""}<b>${esc(item.label)}</b></span>` +
            (item.meta ? `<small>${esc(item.meta)}</small>` : "") +
            "</button>"
          );
        })
        .join("") +
      (filtered.length > maxRender
        ? `<div class="combo-empty">仅显示前 ${maxRender} / ${filtered.length} 项，请继续输入关键词缩小范围</div>`
        : "");
  };

  const openList = (query = "") => {
    open = true;
    listEl.hidden = false;
    input.setAttribute("aria-expanded", "true");
    renderOptions(query);
  };

  const choose = (val) => {
    currentValue = val;
    closeList();
    if (typeof onChange === "function") onChange(val);
  };

  input.addEventListener("focus", () => {
    openList("");
    input.select();
  });

  input.addEventListener("compositionstart", () => {
    composing = true;
  });

  input.addEventListener("compositionend", () => {
    composing = false;
    if (open) renderOptions(input.value);
  });

  input.addEventListener("input", () => {
    if (composing) return;
    if (!open) openList(input.value);
    else renderOptions(input.value);
    clearBtn.hidden = !input.value;
    activeIndex = 0;
  });

  input.addEventListener("keydown", (e) => {
    if (!open && (e.key === "ArrowDown" || e.key === "Enter")) {
      openList("");
      e.preventDefault();
      return;
    }
    if (!open) return;
    const shownCount = Math.min(filtered.length, maxRender);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (shownCount) {
        activeIndex = (activeIndex + 1) % shownCount;
        renderOptions(input.value);
        listEl.querySelector(".combo-opt.is-active")?.scrollIntoView?.({ block: "nearest" });
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (shownCount) {
        activeIndex = (activeIndex - 1 + shownCount) % shownCount;
        renderOptions(input.value);
        listEl.querySelector(".combo-opt.is-active")?.scrollIntoView?.({ block: "nearest" });
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (activeIndex >= 0 && activeIndex < shownCount) {
        choose(filtered[activeIndex].value);
      } else if (shownCount === 1) {
        choose(filtered[0].value);
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeList();
      input.blur();
    }
  });

  clearBtn.addEventListener("mousedown", (e) => {
    e.preventDefault();
    choose("");
    input.focus();
  });

  listEl.addEventListener("mousedown", (e) => {
    const optBtn = e.target.closest("[data-combo-val]");
    if (!optBtn) return;
    e.preventDefault();
    choose(optBtn.dataset.comboVal);
  });

  const onDocClick = (e) => {
    if (!container.isConnected) {
      document.removeEventListener("mousedown", onDocClick);
      return;
    }
    if (open && !container.contains(e.target)) closeList();
  };
  document.addEventListener("mousedown", onDocClick);

  syncInputText();
  return {
    setValue(next) {
      currentValue = next || "";
      syncInputText();
    },
    destroy() {
      document.removeEventListener("mousedown", onDocClick);
    },
  };
}
