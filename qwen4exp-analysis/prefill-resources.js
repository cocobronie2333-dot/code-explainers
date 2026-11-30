(() => {
  "use strict";

  const { chunks, referenceChunk, forwardIndex, rows, gaps } = window.qwenPrefillResources;
  const element = id => document.getElementById(id);
  const chunkPicker = element("resource-chunk");
  const pmuScope = element("resource-pmu-scope");
  const operatorList = element("resource-operators");
  const gapList = element("resource-gaps");
  const labels = { cube: "Cube / AIC 计算", vector: "Vector / AIV 计算", move: "内存搬运", comm: "TP 通信" };
  const metrics = ["MTE1", "MTE2", "MTE3", "Vector", "Cube", "Scalar", "Fixpipe"];
  const duration = value => value == null ? "—" : value >= 1000 ? `${(value / 1000).toFixed(3)} ms` : `${value.toFixed(2)} μs`;

  function add(parent, type, className, text) {
    const node = document.createElement(type);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    parent.append(node);
    return node;
  }

  for (let chunk = 1; chunk <= chunks; chunk++) {
    chunkPicker.add(new Option(`Chunk ${chunk}`, chunk, false, chunk === referenceChunk));
  }
  add(operatorList, "h3", "resource-stage", "forward 前 · 入口准备");
  const operatorViews = rows.map((row, index) => {
    if (index === forwardIndex) {
      add(operatorList, "hr", "resource-forward-line").ariaLabel = "model.forward 入口";
      add(operatorList, "h3", "resource-stage", "进入 model.forward · 第 0 层");
    }
    const line = add(operatorList, "article", "resource-row");
    line.dataset.resource = row.resource;
    const info = add(line, "div", "resource-op-info");
    add(info, "h3", "", row.label);
    add(info, "p", "resource-op-detail", row.detail);
    const sources = [row.source, row.taskType].filter(Boolean).join(" · ");
    const provenance = add(info, "p", "resource-task", sources);
    if (row.names.length) provenance.title = row.names.join(" / ");
    const badge = add(line, "div", "resource-op-label");
    add(badge, "span", "resource-badge", row.taskType === "MIX_AIC" ? "AIC 混合任务" : labels[row.resource]);
    if (row.historical) add(badge, "small", "", "同名 Type 有 Decode B1–B80");
    const chart = add(line, "div", "resource-op-chart");
    const bars = add(chart, "div", "resource-mini-bars");
    bars.setAttribute("role", "img");
    bars.setAttribute("aria-label", row.us.map((value, i) => `Chunk ${i + 1} ${duration(value)}`).join("，"));
    const scale = Math.max(...row.us);
    const marks = row.us.map((value, i) => {
      const tick = add(bars, "span", value == null ? "resource-no-sample" : "");
      tick.title = `Chunk ${i + 1} · ${duration(value)}`;
      if (value != null) tick.style.setProperty("--bar-height", `${100 * value / scale}%`);
      return tick;
    });
    const reading = add(chart, "p", "resource-reading");
    add(reading, "span", "", `P50 ${duration(row.medianUs)}`);
    const pmu = add(line, "div", "resource-pmu");
    const status = add(pmu, "p", "resource-pmu-status");
    const counters = add(pmu, "dl", "resource-counters");
    const values = metrics.map(metric => {
      const counter = add(counters, "div", "");
      add(counter, "dt", "", metric);
      return add(counter, "dd", "");
    });
    return { row, marks, selected: add(reading, "strong", ""), status, counters, values };
  });

  const gapScale = Math.max(...gaps.slice(1).flatMap(gap => gap.us));
  const gapViews = gaps.map((gap, index) => {
    const line = add(gapList, "article", "resource-gap-row");
    const info = add(line, "div", "");
    add(info, "h3", "", `${String(gap.id).padStart(2, "0")} · ${gap.left} → ${gap.right}`);
    add(info, "p", "resource-op-detail", gap.reason);
    const chart = add(line, "div", "resource-gap-chart");
    const plot = add(chart, "div", "resource-gap-track");
    const before = add(plot, "span", "resource-gap-before");
    const after = add(plot, "span", "resource-gap-after");
    add(chart, "p", "resource-reading", index === 0 ? "独立时间刻度" : "与 02–13 共用刻度");
    const values = add(line, "div", "resource-gap-values");
    const selected = add(values, "strong", "");
    const parts = add(values, "small", "");
    return { gap, plot, before, after, selected, parts, scale: index === 0 ? Math.max(...gap.us) : gapScale };
  });

  function showChunk() {
    const chunk = Number(chunkPicker.value);
    const index = chunk - 1;
    const aggregate = pmuScope.value === "aggregate";
    for (const { row, marks, selected, status, counters, values } of operatorViews) {
      marks.forEach((mark, i) => mark.classList.toggle("resource-active-chunk", i === index));
      const count = row.counts[index];
      const suffix = count > 1 ? ` · ${count} 笔合计` : "";
      selected.textContent = `C${chunk} ${duration(row.us[index])}${suffix}`;
      const pmu = aggregate ? row.pmu : row.pmu.byChunk[index];
      const taskCount = aggregate ? row.counts.reduce((sum, value) => sum + value, 0) : count;
      const scope = aggregate ? "12 chunk" : `C${chunk}`;
      counters.hidden = !pmu?.count;
      if (pmu?.count) {
        status.textContent = `${scope} · ${pmu.count}/${taskCount} 次有 PMU`;
        const maximum = Math.max(...Object.values(pmu.values).filter(Number.isFinite));
        for (const [i, metric] of metrics.entries()) {
          const value = pmu.values[metric];
          values[i].textContent = value == null ? "—" : `${value.toFixed(1)}%`;
          values[i].parentElement.classList.toggle("resource-top-counter", value === maximum && maximum > 0);
        }
      } else if (!taskCount) {
        status.textContent = `${scope} · 未观测到该任务`;
      } else {
        status.textContent = row.resource === "comm" ? "无 AICore PMU · HCCL 集合通信" : "无 AICore PMU · UBDMA 搬运";
      }
    }
    for (const { gap, plot, before, after, selected, parts, scale } of gapViews) {
      const left = gap.beforeUs[index];
      const right = gap.afterUs[index];
      before.style.width = `${100 * left / scale}%`;
      after.style.width = `${100 * right / scale}%`;
      plot.title = `Host 发起前 ${duration(left)} · 发起后 ${duration(right)}`;
      selected.textContent = `C${chunk} ${duration(gap.us[index])}`;
      parts.textContent = `前 ${duration(left)} · 后 ${duration(right)}`;
    }
  }
  chunkPicker.addEventListener("change", showChunk);
  pmuScope.addEventListener("change", showChunk);
  showChunk();

  const header = ["task", "chunk", "source", "task_type", "duration_us", "task_count", "pmu_count", "status",
    ...metrics.map(metric => `${metric}_pct`)];
  const pmuRows = rows.flatMap(row => row.counts.map((count, i) => {
    const pmu = row.pmu.byChunk[i];
    const status = pmu ? "PMU" : !count ? "NO_TASK_IN_CHUNK" :
      row.resource === "comm" ? "HCCL_GROUP_NO_AICORE_PMU" : "UBDMA_NO_AICORE_PMU";
    return [row.label, i + 1, row.source, row.taskType, row.us[i], count, pmu?.count ?? 0, status,
      ...metrics.map(metric => pmu?.values[metric])];
  }));
  const csv = [header, ...pmuRows].map(row => row.map(value =>
    '"' + String(value ?? "").replaceAll('"', '""') + '"').join(",")).join("\r\n");
  element("resource-pmu-download").href = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));

  const decodePicker = element("resource-decode-batch");
  const decodeRows = element("resource-decode-rows");
  const types = [...new Set(rows.map(row => row.historical).filter(Boolean))];
  const hardware = [["950DT", window.qwenReducedDecodeSweep.dt], ["A3", window.qwenReducedDecodeSweep.a3]];
  for (const { batch } of hardware[0][1].verified) {
    decodePicker.add(new Option(`B${batch}`, batch, false, batch === 8));
  }

  function showDecode() {
    const batch = Number(decodePicker.value);
    decodeRows.replaceChildren();
    for (const type of types) {
      for (const [device, data] of hardware) {
        const point = data.kernels.find(kernel => kernel.name === type)?.points.find(sample => sample.batch === batch);
        const values = metrics.map(metric => point?.pipeline?.scores?.[metric]);
        const max = Math.max(...values.filter(Number.isFinite));
        const tr = add(decodeRows, "tr", "");
        add(tr, "th", "resource-task", type).scope = "row";
        add(tr, "td", "", device);
        add(tr, "td", "", point?.mean_us?.toFixed(2) ?? "—");
        add(tr, "td", "", point?.pipeline ? `${point.pipeline.coverage.toFixed(1)}%` : "—");
        for (const value of values) {
          add(tr, "td", value === max && max > 0 ? "resource-top-counter" : "", value == null ? "—" : `${value.toFixed(1)}%`);
        }
      }
    }
  }
  decodePicker.addEventListener("change", showDecode);
  showDecode();
})();
