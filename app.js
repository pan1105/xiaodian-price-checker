(function () {
  "use strict";

  const STORAGE_KEY = "simple-store-price-products-v1";
  const PRODUCT_UNITS = ["件", "提", "瓶", "袋", "包", "盒", "箱"];
  const SAMPLE_PRODUCTS = [
    { barcode: "6901234567892", name: "矿泉水 550ml（示例）", price: 2, unit: "瓶" },
    { barcode: "6901028075763", name: "无糖乌龙茶 500ml（示例）", price: 4.5, unit: "瓶" },
    { barcode: "6925303750053", name: "原味薯片 70g（示例）", price: 6, unit: "袋" },
    { barcode: "6954767420127", name: "抽取式纸巾 3层（示例）", price: 13, unit: "包" },
    { barcode: "12345670", name: "测试商品（EAN-8 示例）", price: 1.5, unit: "个" }
  ];

  const byId = (id) => document.getElementById(id);
  const elements = {
    searchForm: byId("searchForm"), searchInput: byId("searchInput"), clearSearchButton: byId("clearSearchButton"),
    emptyState: byId("emptyState"), priceCard: byId("priceCard"), notFoundCard: byId("notFoundCard"),
    notFoundText: byId("notFoundText"), resultName: byId("resultName"), resultBarcode: byId("resultBarcode"),
    resultUnit: byId("resultUnit"), resultPrice: byId("resultPrice"), matchesSection: byId("matchesSection"),
    matchesCount: byId("matchesCount"), matchList: byId("matchList"), productSummary: byId("productSummary"),
    manageButton: byId("manageButton"), installButton: byId("installButton"), installDialog: byId("installDialog"),
    manageDialog: byId("manageDialog"), productTableBody: byId("productTableBody"),
    mobileProductList: byId("mobileProductList"), addProductButton: byId("addProductButton"),
    addMissingButton: byId("addMissingButton"), exportCsvButton: byId("exportCsvButton"), exportXlsxButton: byId("exportXlsxButton"), csvInput: byId("csvInput"),
    restoreSampleButton: byId("restoreSampleButton"), productDialog: byId("productDialog"),
    productDialogTitle: byId("productDialogTitle"), productForm: byId("productForm"),
    productOriginalBarcode: byId("productOriginalBarcode"), productBarcode: byId("productBarcode"),
    productName: byId("productName"), productPrice: byId("productPrice"), productUnit: byId("productUnit"),
    productFormError: byId("productFormError"), liveScanButton: byId("liveScanButton"), liveScanText: byId("liveScanText"),
    liveScanInput: byId("liveScanInput"), productScanInput: byId("productScanInput"),
    photoInput: byId("photoInput"), scanDialog: byId("scanDialog"), closeScannerButton: byId("closeScannerButton"),
    scanVideo: byId("scanVideo"), scanCanvas: byId("scanCanvas"), scannerPlaceholder: byId("scannerPlaceholder"),
    scannerMessage: byId("scannerMessage"), scannerPhotoInput: byId("scannerPhotoInput"), toast: byId("toast")
  };

  let products = loadProducts();
  let pendingBarcode = "";
  let cameraStream = null;
  let scanning = false;
  let scanTimer = null;
  let nativeDetector = null;
  let toastTimer = null;
  let deferredInstallPrompt = null;

  function openDialog(dialog) {
    if (typeof dialog.showModal === "function") {
      if (!dialog.open) dialog.showModal();
      return;
    }
    dialog.setAttribute("open", "");
    dialog.classList.add("modal-fallback-open");
    document.body.classList.add("dialog-fallback-active");
  }

  function closeDialog(dialog) {
    if (typeof dialog.close === "function") {
      if (dialog.open) dialog.close();
      return;
    }
    dialog.removeAttribute("open");
    dialog.classList.remove("modal-fallback-open");
    if (!document.querySelector(".modal-fallback-open")) document.body.classList.remove("dialog-fallback-active");
    dialog.dispatchEvent(new Event("close"));
  }

  function cleanBarcode(value) {
    return String(value || "").trim().replace(/[\s-]/g, "");
  }

  function normalizeProduct(product) {
    return {
      barcode: cleanBarcode(product.barcode),
      name: String(product.name || "").trim(),
      price: Math.round((Number(product.price) || 0) * 100) / 100,
      unit: String(product.unit || "件").trim() || "件"
    };
  }

  function loadProducts() {
    try {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (Array.isArray(stored)) return stored.map(normalizeProduct).filter((item) => item.barcode && item.name);
    } catch (error) {
      // Invalid local data falls back to the included examples.
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(SAMPLE_PRODUCTS));
    return SAMPLE_PRODUCTS.map((item) => ({ ...item }));
  }

  function saveProducts() {
    products.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(products));
    renderProductManagement();
    elements.productSummary.textContent = `共 ${products.length} 件商品`;
  }

  function barcodeVariants(barcode) {
    const value = cleanBarcode(barcode);
    const variants = new Set([value]);
    if (/^0\d{12}$/.test(value)) variants.add(value.slice(1));
    if (/^\d{12}$/.test(value)) variants.add(`0${value}`);
    return variants;
  }

  function findExactBarcode(barcode) {
    const variants = barcodeVariants(barcode);
    return products.find((product) => {
      const productVariants = barcodeVariants(product.barcode);
      return [...variants].some((value) => productVariants.has(value));
    });
  }

  function resetResults() {
    elements.emptyState.hidden = false;
    elements.priceCard.hidden = true;
    elements.notFoundCard.hidden = true;
    elements.matchesSection.hidden = true;
  }

  function showProduct(product) {
    elements.emptyState.hidden = true;
    elements.notFoundCard.hidden = true;
    elements.matchesSection.hidden = true;
    elements.priceCard.hidden = false;
    elements.resultName.textContent = product.name;
    elements.resultBarcode.textContent = product.barcode;
    elements.resultUnit.textContent = product.unit;
    elements.resultPrice.textContent = Number(product.price).toFixed(2);
  }

  function showMatches(matches) {
    elements.emptyState.hidden = true;
    elements.priceCard.hidden = true;
    elements.notFoundCard.hidden = true;
    elements.matchesSection.hidden = false;
    elements.matchesCount.textContent = `${matches.length} 个结果`;
    elements.matchList.replaceChildren(...matches.slice(0, 30).map((product) => {
      const button = document.createElement("button");
      button.className = "match-item";
      button.type = "button";
      const detail = document.createElement("span");
      const name = document.createElement("strong");
      name.textContent = product.name;
      const barcode = document.createElement("small");
      barcode.textContent = `${product.barcode} · ${product.unit}`;
      detail.append(name, barcode);
      const price = document.createElement("b");
      price.textContent = `¥${Number(product.price).toFixed(2)}`;
      button.append(detail, price);
      button.addEventListener("click", () => showProduct(product));
      return button;
    }));
  }

  function showNotFound(query) {
    pendingBarcode = /^\d{6,20}$/.test(cleanBarcode(query)) ? cleanBarcode(query) : "";
    elements.emptyState.hidden = true;
    elements.priceCard.hidden = true;
    elements.matchesSection.hidden = true;
    elements.notFoundCard.hidden = false;
    elements.notFoundText.textContent = pendingBarcode
      ? `条码 ${pendingBarcode} 尚未录入，可以现在添加。`
      : `没有匹配“${query}”的商品，请检查名称或添加商品。`;
  }

  function search(query, options = {}) {
    const value = String(query || "").trim();
    if (!value) {
      resetResults();
      return;
    }
    const digits = cleanBarcode(value);
    const exact = /^\d{6,20}$/.test(digits) ? findExactBarcode(digits) : null;
    if (exact) {
      showProduct(exact);
    } else {
      const folded = value.toLocaleLowerCase("zh-CN");
      const matches = products.filter((product) => product.name.toLocaleLowerCase("zh-CN").includes(folded));
      if (matches.length === 1) showProduct(matches[0]);
      else if (matches.length > 1) showMatches(matches);
      else if (!options.silent) showNotFound(value);
    }
  }

  function toast(message) {
    clearTimeout(toastTimer);
    elements.toast.textContent = message;
    elements.toast.classList.add("show");
    toastTimer = setTimeout(() => elements.toast.classList.remove("show"), 2600);
  }

  function openProductDialog(product, scannedBarcode = "") {
    const editing = Boolean(product);
    elements.productDialogTitle.textContent = editing ? "编辑商品" : "添加商品";
    elements.productOriginalBarcode.value = editing ? product.barcode : "";
    elements.productBarcode.value = editing ? product.barcode : (scannedBarcode || pendingBarcode);
    elements.productName.value = editing ? product.name : "";
    elements.productPrice.value = editing ? Number(product.price).toFixed(2) : "";
    elements.productUnit.querySelectorAll("option[data-original-unit]").forEach((option) => option.remove());
    const unit = editing ? product.unit : "件";
    if (!PRODUCT_UNITS.includes(unit)) {
      const originalUnit = document.createElement("option");
      originalUnit.value = unit;
      originalUnit.textContent = `${unit}（原单位）`;
      originalUnit.dataset.originalUnit = "true";
      elements.productUnit.append(originalUnit);
    }
    elements.productUnit.value = unit;
    elements.productFormError.textContent = "";
    openDialog(elements.productDialog);
    setTimeout(() => (elements.productBarcode.value ? elements.productName : elements.productBarcode).focus(), 30);
  }

  function handleProductSubmit(event) {
    event.preventDefault();
    const product = normalizeProduct({
      barcode: elements.productBarcode.value,
      name: elements.productName.value,
      price: elements.productPrice.value,
      unit: elements.productUnit.value
    });
    if (!/^\d{6,20}$/.test(product.barcode)) {
      elements.productFormError.textContent = "条码应为 6～20 位数字。";
      return;
    }
    if (!product.name) {
      elements.productFormError.textContent = "请填写商品名称。";
      return;
    }
    const priceValue = Number(elements.productPrice.value);
    if (!elements.productPrice.value.trim() || !Number.isFinite(priceValue) || priceValue < 0) {
      elements.productFormError.textContent = "请填写正确的售价。";
      return;
    }
    const originalBarcode = elements.productOriginalBarcode.value;
    const conflict = products.find((item) => item.barcode === product.barcode && item.barcode !== originalBarcode);
    if (conflict) {
      elements.productFormError.textContent = `这个条码已属于“${conflict.name}”。`;
      return;
    }
    if (originalBarcode) {
      const index = products.findIndex((item) => item.barcode === originalBarcode);
      if (index >= 0) products[index] = product;
    } else {
      products.push(product);
    }
    saveProducts();
    closeDialog(elements.productDialog);
    pendingBarcode = "";
    toast(originalBarcode ? "商品已更新" : "商品已添加");
  }

  function productRow(product) {
    const row = document.createElement("tr");
    [product.barcode, product.name, `¥${Number(product.price).toFixed(2)}`, product.unit].forEach((value) => {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    });
    const actionCell = document.createElement("td");
    actionCell.className = "row-actions";
    actionCell.append(makeActionButton("编辑", () => openProductDialog(product)), makeActionButton("删除", () => deleteProduct(product), true));
    row.append(actionCell);
    return row;
  }

  function makeActionButton(label, handler, danger = false) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `mini-button${danger ? " delete" : ""}`;
    button.textContent = label;
    button.addEventListener("click", handler);
    return button;
  }

  function mobileProductCard(product) {
    const card = document.createElement("article");
    card.className = "mobile-product-card";
    const info = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = product.name;
    const barcode = document.createElement("small");
    barcode.textContent = `${product.barcode} · ${product.unit}`;
    info.append(name, barcode);
    const price = document.createElement("b");
    price.textContent = `¥${Number(product.price).toFixed(2)}`;
    const actions = document.createElement("div");
    actions.className = "row-actions";
    actions.append(makeActionButton("编辑", () => openProductDialog(product)), makeActionButton("删除", () => deleteProduct(product), true));
    card.append(info, price, actions);
    return card;
  }

  function renderProductManagement() {
    elements.productTableBody.replaceChildren(...products.map(productRow));
    elements.mobileProductList.replaceChildren(...products.map(mobileProductCard));
    elements.productSummary.textContent = `共 ${products.length} 件商品`;
  }

  function deleteProduct(product) {
    if (!window.confirm(`确定删除“${product.name}”吗？`)) return;
    products = products.filter((item) => item.barcode !== product.barcode);
    saveProducts();
    toast("商品已删除");
  }

  function parseCsv(text) {
    const rows = [];
    let row = [];
    let field = "";
    let quoted = false;
    const source = text.replace(/^\uFEFF/, "");
    for (let index = 0; index <= source.length; index += 1) {
      const character = source[index] || "\n";
      if (quoted) {
        if (character === '"' && source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else if (character === '"') quoted = false;
        else field += character;
      } else if (character === '"') quoted = true;
      else if (character === ",") { row.push(field); field = ""; }
      else if (character === "\n") {
        row.push(field.replace(/\r$/, ""));
        if (row.some((value) => value.trim())) rows.push(row);
        row = [];
        field = "";
      } else field += character;
    }
    return rows;
  }

  function headerIndex(headers, aliases) {
    return headers.findIndex((header) => aliases.includes(header.trim().toLocaleLowerCase("zh-CN")));
  }

  async function importCsv(file) {
    try {
      const rows = parseCsv(await file.text());
      if (rows.length < 2) throw new Error("CSV 中没有商品数据");
      const headers = rows[0];
      const barcodeIndex = headerIndex(headers, ["条码", "商品条码", "barcode", "code"]);
      const nameIndex = headerIndex(headers, ["商品名称", "名称", "name", "商品名"]);
      const priceIndex = headerIndex(headers, ["售价", "价格", "price", "零售价"]);
      const unitIndex = headerIndex(headers, ["单位", "unit"]);
      if ([barcodeIndex, nameIndex, priceIndex].some((index) => index < 0)) throw new Error("表头至少需要：条码、商品名称、售价");
      let imported = 0;
      let updated = 0;
      rows.slice(1).forEach((row) => {
        const product = normalizeProduct({
          barcode: row[barcodeIndex], name: row[nameIndex], price: String(row[priceIndex] || "").replace("¥", ""),
          unit: unitIndex >= 0 ? row[unitIndex] : "件"
        });
        if (!/^\d{6,20}$/.test(product.barcode) || !product.name || !Number.isFinite(product.price)) return;
        const index = products.findIndex((item) => item.barcode === product.barcode);
        if (index >= 0) { products[index] = product; updated += 1; }
        else { products.push(product); imported += 1; }
      });
      saveProducts();
      toast(`导入完成：新增 ${imported}，更新 ${updated}`);
    } catch (error) {
      toast(`导入失败：${error.message}`);
    } finally {
      elements.csvInput.value = "";
    }
  }

  function csvEscape(value) {
    const text = String(value ?? "");
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }

  function exportCsv() {
    const rows = [["条码", "商品名称", "售价", "单位"], ...products.map((product) => [product.barcode, product.name, Number(product.price).toFixed(2), product.unit])];
    const csv = `\uFEFF${rows.map((row) => row.map(csvEscape).join(",")).join("\r\n")}`;
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `商品表-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportExcel() {
    try {
      ShopPriceExcel.download(products, `商品表-${new Date().toISOString().slice(0, 10)}.xlsx`);
      toast(`已导出 ${products.length} 件商品到 Excel`);
    } catch (error) {
      toast("Excel 导出失败，请重试");
    }
  }

  async function imageFromFile(file) {
    if ("createImageBitmap" in window) return createImageBitmap(file);
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = url; });
      return image;
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  async function scanPhoto(file, purpose = "search") {
    if (!file) return;
    toast("正在识别条形码…");
    try {
      const image = await imageFromFile(file);
      const sourceWidth = image.width || image.naturalWidth;
      const sourceHeight = image.height || image.naturalHeight;
      const scale = Math.min(1, 1600 / Math.max(sourceWidth, sourceHeight));
      elements.scanCanvas.width = Math.max(1, Math.round(sourceWidth * scale));
      elements.scanCanvas.height = Math.max(1, Math.round(sourceHeight * scale));
      elements.scanCanvas.getContext("2d", { willReadFrequently: true }).drawImage(image, 0, 0, elements.scanCanvas.width, elements.scanCanvas.height);
      if (image.close) image.close();
      nativeDetector ||= await LocalBarcodeScanner.createNativeDetector();
      const result = await LocalBarcodeScanner.detect(elements.scanCanvas, nativeDetector);
      if (result) handleScannedCode(result.rawValue, purpose);
      else toast("未识别到条形码，请靠近一些并保持画面清晰");
    } catch (error) {
      toast("照片读取失败，请重新拍摄");
    } finally {
      elements.liveScanInput.value = "";
      elements.productScanInput.value = "";
      elements.photoInput.value = "";
      elements.scannerPhotoInput.value = "";
    }
  }

  function handleScannedCode(rawValue, purpose = "search") {
    const value = cleanBarcode(rawValue);
    if (!value) return;
    stopCamera();
    if (elements.scanDialog.hasAttribute("open")) closeDialog(elements.scanDialog);
    if (navigator.vibrate) navigator.vibrate(80);
    if (purpose === "product") {
      const existing = findExactBarcode(value);
      openProductDialog(existing || null, value);
      toast(existing ? `已找到商品：${existing.name}` : `已读取条码：${value}`);
      return;
    }
    elements.searchInput.value = value;
    elements.clearSearchButton.hidden = false;
    search(value);
    toast(`已识别：${value}`);
  }

  async function startCamera() {
    openDialog(elements.scanDialog);
    elements.scannerPlaceholder.hidden = false;
    elements.scannerPlaceholder.innerHTML = '<div class="spinner"></div><p>正在启动摄像头…</p>';
    elements.scannerMessage.textContent = "请保持手机稳定，条形码横向放置";
    if (!navigator.mediaDevices?.getUserMedia) {
      elements.scannerPlaceholder.innerHTML = "<p>当前打开方式不允许实时摄像头</p><p>请点击下方“改用拍照识别”</p>";
      return;
    }
    try {
      cameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false
      });
      elements.scanVideo.srcObject = cameraStream;
      await elements.scanVideo.play();
      nativeDetector ||= await LocalBarcodeScanner.createNativeDetector();
      elements.scannerPlaceholder.hidden = true;
      scanning = true;
      scanNextFrame();
    } catch (error) {
      const insecure = !window.isSecureContext;
      elements.scannerPlaceholder.innerHTML = insecure
        ? "<p>浏览器只允许 HTTPS 页面实时调用摄像头</p><p>局域网使用时请改用拍照识别</p>"
        : "<p>无法打开摄像头</p><p>请允许摄像头权限，或改用拍照识别</p>";
      elements.scannerMessage.textContent = "拍照识别同样在本机完成";
    }
  }

  async function scanNextFrame() {
    if (!scanning || !cameraStream) return;
    try {
      if (elements.scanVideo.readyState >= 2) {
        const width = elements.scanVideo.videoWidth;
        const height = elements.scanVideo.videoHeight;
        const scale = Math.min(1, 960 / Math.max(width, height));
        elements.scanCanvas.width = Math.max(1, Math.round(width * scale));
        elements.scanCanvas.height = Math.max(1, Math.round(height * scale));
        elements.scanCanvas.getContext("2d", { willReadFrequently: true }).drawImage(elements.scanVideo, 0, 0, elements.scanCanvas.width, elements.scanCanvas.height);
        const result = await LocalBarcodeScanner.detect(elements.scanCanvas, nativeDetector);
        if (result) {
          handleScannedCode(result.rawValue);
          return;
        }
      }
    } catch (error) {
      // Keep scanning transient frames.
    }
    scanTimer = setTimeout(scanNextFrame, 260);
  }

  function stopCamera() {
    scanning = false;
    clearTimeout(scanTimer);
    scanTimer = null;
    if (cameraStream) cameraStream.getTracks().forEach((track) => track.stop());
    cameraStream = null;
    elements.scanVideo.srcObject = null;
  }

  elements.searchForm.addEventListener("submit", (event) => { event.preventDefault(); search(elements.searchInput.value); });
  elements.searchInput.addEventListener("input", () => {
    elements.clearSearchButton.hidden = !elements.searchInput.value;
    if (!elements.searchInput.value.trim()) resetResults();
  });
  elements.clearSearchButton.addEventListener("click", () => {
    elements.searchInput.value = "";
    elements.clearSearchButton.hidden = true;
    resetResults();
    elements.searchInput.focus();
  });
  elements.manageButton.addEventListener("click", () => { renderProductManagement(); openDialog(elements.manageDialog); });
  elements.installButton.addEventListener("click", async () => {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      return;
    }
    openDialog(elements.installDialog);
  });
  elements.addProductButton.addEventListener("click", () => openProductDialog());
  elements.addMissingButton.addEventListener("click", () => openProductDialog());
  elements.productForm.addEventListener("submit", handleProductSubmit);
  elements.exportXlsxButton.addEventListener("click", exportExcel);
  elements.exportCsvButton.addEventListener("click", exportCsv);
  elements.csvInput.addEventListener("change", () => importCsv(elements.csvInput.files[0]));
  elements.restoreSampleButton.addEventListener("click", () => {
    if (!window.confirm("这会用示例商品替换当前商品表，确定继续吗？")) return;
    products = SAMPLE_PRODUCTS.map((item) => ({ ...item }));
    saveProducts();
    toast("已恢复示例商品");
  });
  const realtimeCameraAvailable = Boolean(window.isSecureContext && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  if (realtimeCameraAvailable) {
    elements.liveScanButton.addEventListener("click", (event) => { event.preventDefault(); startCamera(); });
  } else {
    elements.liveScanText.textContent = "拍照扫码";
  }
  elements.closeScannerButton.addEventListener("click", () => { stopCamera(); closeDialog(elements.scanDialog); });
  elements.scanDialog.addEventListener("close", stopCamera);
  elements.liveScanInput.addEventListener("change", () => scanPhoto(elements.liveScanInput.files[0]));
  elements.productScanInput.addEventListener("change", () => scanPhoto(elements.productScanInput.files[0], "product"));
  elements.photoInput.addEventListener("change", () => scanPhoto(elements.photoInput.files[0]));
  elements.scannerPhotoInput.addEventListener("change", () => scanPhoto(elements.scannerPhotoInput.files[0]));
  document.querySelectorAll("[data-close-dialog]").forEach((button) => {
    button.addEventListener("click", () => closeDialog(byId(button.dataset.closeDialog)));
  });
  document.querySelectorAll("dialog").forEach((dialog) => {
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) closeDialog(dialog);
    });
  });

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
  });
  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    elements.installButton.hidden = true;
    toast("已安装到主屏幕");
  });
  if (window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true) {
    elements.installButton.hidden = true;
  }

  renderProductManagement();
  resetResults();
  const initialQuery = new URLSearchParams(window.location.search).get("q");
  if (initialQuery) {
    elements.searchInput.value = initialQuery;
    elements.clearSearchButton.hidden = false;
    search(initialQuery);
  }
  if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}());
