// public/js/receipt.js

let unreceiptedCache = [];
let rcpSortColumn = 'date';
let rcpSortAsc = true;
let isGeneratingReceipts = false;

document.addEventListener('DOMContentLoaded', function () {
  initRcpFilters();
});

function initRcpFilters() {
  const now = new Date();
  const currentMonth = String(now.getMonth() + 1).padStart(2, '0');
  const currentYearBE = String(now.getFullYear() + 543);

  const monthSelect = document.getElementById("rcpFilterMonth");
  if (monthSelect) {
    monthSelect.value = currentMonth;
  }

  const yearSelect = document.getElementById("rcpFilterYear");
  if (yearSelect) {
    let html = '';
    const startYearBE = parseInt(currentYearBE, 10) - 2;
    for (let y = startYearBE; y <= startYearBE + 4; y++) {
      const selected = (String(y) === currentYearBE) ? 'selected' : '';
      html += `<option value="${y}" ${selected}>${y}</option>`;
    }
    yearSelect.innerHTML = html;
  }

  loadUnreceiptedData();
}

async function loadUnreceiptedData() {
  const m = document.getElementById('rcpFilterMonth').value;
  const yBE = document.getElementById('rcpFilterYear').value;
  const yAD = parseInt(yBE, 10) - 543;
  const yearMonth = `${yAD}-${m}`;

  const tbody = document.getElementById('unreceiptedTableBody');
  if (tbody) {
    tbody.innerHTML = `
      <tr>
        <td colspan="10" class="text-center py-4 text-muted">
          <div class="spinner-border spinner-border-sm text-primary me-2" role="status">
            <span class="visually-hidden">Loading...</span>
          </div>
          กำลังดึงข้อมูลรายการค้างออกใบเสร็จ...
        </td>
      </tr>
    `;
  }

  try {
    const res = await getUnreceiptedSalesRecords(yearMonth);
    renderUnreceiptedTable(res);
  } catch (err) {
    console.error("❌ Error loading unreceipted data:", err);
    if (typeof Swal !== 'undefined') {
      Swal.fire('เกิดข้อผิดพลาด', err.toString(), 'error');
    }
  }
}

function updateRcpBuyerDropdown(dataList) {
  const selectEl = document.getElementById('rcpBuyerFilter');
  if (!selectEl) return;

  const currentVal = selectEl.value;
  let buyers = [];

  if (Array.isArray(dataList)) {
    dataList.forEach(item => {
      const bName = (item.buyerName || '').trim();
      if (bName && bName !== '-' && !buyers.includes(bName)) {
        buyers.push(bName);
      }
    });
  }

  buyers.sort((a, b) => a.localeCompare(b, 'th'));

  let html = '<option value="ALL">-- แสดงทั้งหมด --</option>';
  buyers.forEach(b => {
    const selected = (b === currentVal) ? 'selected' : '';
    html += `<option value="${b}" ${selected}>${b}</option>`;
  });

  selectEl.innerHTML = html;
}

function renderUnreceiptedTable(res) {
  const tbody = document.getElementById('unreceiptedTableBody');
  if (!tbody) return;

  if (!res || !res.success || !res.data || res.data.length === 0) {
    tbody.innerHTML = '<tr><td colspan="10" class="text-center py-4 text-muted">ไม่พบรายการที่ค้างออกใบเสร็จรับเงินในเดือนนี้</td></tr>';
    unreceiptedCache = [];
    updateRcpBuyerDropdown([]);
    return;
  }

  unreceiptedCache = res.data;
  updateRcpBuyerDropdown(unreceiptedCache);
  updateSortIcons();
  filterUnreceiptedTable();
}

function filterUnreceiptedTable() {
  const buyerFilter = document.getElementById('rcpBuyerFilter') ? document.getElementById('rcpBuyerFilter').value : 'ALL';
  const tbody = document.getElementById('unreceiptedTableBody');
  if (!tbody) return;

  let filtered = unreceiptedCache.filter(item => {
    if (buyerFilter && buyerFilter !== 'ALL') {
      return ((item.buyerName || '').trim() === buyerFilter);
    }
    return true;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = '<tr><td colspan="10" class="text-center py-4 text-muted">ไม่พบรายการตามผู้ซื้อที่กรอง</td></tr>';
    return;
  }

  // จัดเรียงข้อมูลใน filtered ตาม rcpSortColumn และ rcpSortAsc
  filtered.sort((a, b) => {
    if (rcpSortColumn === 'qty' || rcpSortColumn === 'liters') {
      const valA = parseFloat(a.qty || a.liters) || 0;
      const valB = parseFloat(b.qty || b.liters) || 0;
      return rcpSortAsc ? valA - valB : valB - valA;
    }

    if (rcpSortColumn === 'unitPrice' || rcpSortColumn === 'pricePerLiter') {
      const valA = parseFloat(a.pricePerLiter || a.unitPrice) || 0;
      const valB = parseFloat(b.pricePerLiter || b.unitPrice) || 0;
      return rcpSortAsc ? valA - valB : valB - valA;
    }

    if (rcpSortColumn === 'totalAmount') {
      const valA = parseFloat(a.totalAmount) || 0;
      const valB = parseFloat(b.totalAmount) || 0;
      return rcpSortAsc ? valA - valB : valB - valA;
    }

    const valA = String(a[rcpSortColumn] ?? '');
    const valB = String(b[rcpSortColumn] ?? '');
    return rcpSortAsc
      ? valA.localeCompare(valB, 'th', { numeric: true, sensitivity: 'base' })
      : valB.localeCompare(valA, 'th', { numeric: true, sensitivity: 'base' });
  });

  let html = '';
  filtered.forEach((item) => {
    html += `
      <tr>
        <td class="text-center"><input type="checkbox" class="rcp-item-check" value="${item.id}"></td>
        <td class="text-center fw-bold text-secondary">${item.saleNo || '-'}</td>
        <td class="text-center">${formatDateThai(item.date)}</td>
        <td class="text-center fw-bold text-success">${item.receiptNo || '-'}</td>
        <td class="fw-bold">${item.buyerName || '-'}</td>
        <td><span class="badge bg-secondary">${item.itemType || '-'}</span></td>
        <td>${item.itemName || '-'}</td>
        <td class="text-end">${fmtNum(item.qty || item.liters)}</td>
        <td class="text-end">${fmtNum(item.pricePerLiter || item.unitPrice)}</td>
        <td class="text-end fw-bold text-primary">${fmtNum(item.totalAmount)}</td>
      </tr>
    `;
  });
  tbody.innerHTML = html;

  const checkAll = document.getElementById('checkAllRcp');
  if (checkAll) checkAll.checked = false;
}

function toggleSelectAllRcp(master) {
  document.querySelectorAll('.rcp-item-check').forEach(cb => cb.checked = master.checked);
}

// 🟢 ออกใบเสร็จรับเงิน (ส่งข้อมูลให้ GAS สร้าง PDF แล้วอัปเดตสถานะลง Firestore)
async function generateBatchReceipts() {
  // 🔒 ป้องกันการกดปุ่มซ้ำซ้อนขณะกำลังสร้างใบเสร็จ
  if (isGeneratingReceipts) return;

  const selectedIds = Array.from(document.querySelectorAll('.rcp-item-check:checked')).map(cb => cb.value);

  if (selectedIds.length === 0) {
    Swal.fire('กรุณาเลือกรายการ', 'โปรดเลือกอย่างน้อย 1 รายการเพื่อออกใบเสร็จรับเงิน', 'warning');
    return;
  }

  const result = await Swal.fire({
    title: `ยืนยันการออกใบเสร็จ (${selectedIds.length} รายการ)?`,
    text: "ระบบจะรันสร้างไฟล์ PDF จาก Google Slides Template 3 รูปแบบตามประเภทสินค้า",
    icon: 'question',
    showCancelButton: true,
    confirmButtonColor: '#198754',
    cancelButtonColor: '#6c757d',
    confirmButtonText: 'ยืนยันและสร้าง PDF',
    cancelButtonText: 'ยกเลิก'
  });

  if (!result.isConfirmed) return;

  isGeneratingReceipts = true; // 🔒 ล็อกสถานะทันทีเมื่อกดยืนยัน

  Swal.fire({
    title: 'กำลังออกใบเสร็จรับเงิน...',
    text: 'กำลังประมวลผลข้อมูลและสร้างไฟล์ PDF',
    allowOutsideClick: false,
    didOpen: () => Swal.showLoading()
  });

  const selectedItems = unreceiptedCache.filter(item => selectedIds.includes(item.id));

  try {
    // ดึงข้อมูลผู้ซื้อทั้งหมดเพื่อแมป ชื่อเต็ม/ที่อยู่/เลขภาษี
    const buyerMap = await getBuyerMapFromFirestore();
    const salesDataForGas = selectedItems.map(item => {
      const bInfo = buyerMap[item.buyerName] || {};
      return {
        id: item.id,
        saleNo: item.saleNo,
        receiptNo: item.receiptNo || '',
        date: item.date,
        buyerName: item.buyerName,
        buyerFullName: bInfo.name || item.buyerName,
        buyerAddress: bInfo.addr || '',
        buyerTaxId: bInfo.tax || '',
        itemType: item.itemType,
        itemName: item.itemName,
        pricePerLiter: item.pricePerLiter,
        unitPrice: item.unitPrice,
        liters: item.liters,
        qty: item.qty,
        totalAmount: item.totalAmount,
        remarks: item.remarks
      };
    });

    // ส่งข้อมูลไปประมวลผลที่ GAS
    let res;
    if (typeof google !== 'undefined' && google.script && google.script.run) {
      google.script.run
        .withSuccessHandler(async (response) => {
          try {
            await handleReceiptResponse(response, selectedIds, selectedItems);
          } finally {
            isGeneratingReceipts = false; // 🔓 ปลดล็อกหลังจัดการผลลัพธ์เสร็จ
          }
        })
        .withFailureHandler(async (err) => {
          try {
            if (typeof writeActivityLog === 'function') {
              await writeActivityLog({
                module: 'RECEIPT',
                functionName: 'generateBatchReceipts',
                action: 'ERROR_CREATE_RECEIPT',
                summary: `ออกใบเสร็จรับเงินไม่สำเร็จ (GAS Error): ${err.message || err}`,
                afterData: { saleNos: selectedItems.map(x => x.saleNo || x.id) }
              });
            }
            Swal.fire('เกิดข้อผิดพลาด', err.toString(), 'error');
            await loadUnreceiptedData(); // 🔄 โหลดข้อมูลใหม่เผื่อฝั่ง GAS บันทึกไปก่อนเน็ตหลุด
          } finally {
            isGeneratingReceipts = false; // 🔓 ปลดล็อกเมื่อเกิด Error
          }
        })
        .createBatchReceiptsFromSalesData(salesDataForGas);
    } else if (typeof callBackendApi === 'function') {
      try {
        res = await callBackendApi('createBatchReceiptsFromSalesData', { salesDataList: salesDataForGas });
        await handleReceiptResponse(res, selectedIds, selectedItems);
      } finally {
        isGeneratingReceipts = false; // 🔓 ปลดล็อกหลัง callBackendApi ทำงานเสร็จ
      }
    } else {
      throw new Error("ไม่พบช่องทางการเชื่อมต่อ Google Apps Script");
    }

  } catch (err) {
    isGeneratingReceipts = false; // 🔓 ปลดล็อกหากเกิด Exception
    console.error("❌ Error generating receipts:", err);
    if (typeof writeActivityLog === 'function') {
      await writeActivityLog({
        module: 'RECEIPT',
        functionName: 'generateBatchReceipts',
        action: 'ERROR_CREATE_RECEIPT',
        summary: `เกิดข้อผิดพลาดระบบตอนออกใบเสร็จรับเงิน: ${err.message || err}`,
        afterData: { saleNos: selectedItems.map(x => x.saleNo || x.id) }
      });
    }
    Swal.fire('เกิดข้อผิดพลาด', err.toString(), 'error');
    await loadUnreceiptedData(); // 🔄 โหลดข้อมูลใหม่เผื่อฝั่ง GAS บันทึกไปก่อนเน็ตหลุด
  }
}

// Helper ประมวลผลผลลัพธ์หลังสร้าง PDF
async function handleReceiptResponse(res, selectedIds, selectedItems = []) {
  const saleNos = selectedItems.map(x => x.saleNo || x.id);
  const receiptNos = (res && Array.isArray(res.receiptNos) && res.receiptNos.length > 0)
    ? res.receiptNos
    : selectedItems.map(x => x.receiptNo).filter(Boolean);
  const totalAmount = selectedItems.reduce((sum, x) => sum + (parseFloat(x.totalAmount) || 0), 0);

  if (res && res.success) {
    // อัปเดตสถานะ isReceiptIssued ลง Firestore Direct
    await updateSalesReceiptStatusInFirestore(selectedIds);

    // 📝 บันทึก Log การออกใบเสร็จรับเงิน
    if (typeof writeActivityLog === 'function') {
      const refLabel = receiptNos.length > 0 ? receiptNos.join(', ') : saleNos.join(', ');
      await writeActivityLog({
        module: 'RECEIPT',
        functionName: 'handleReceiptResponse',
        action: 'CREATE_RECEIPT',
        docId: saleNos.join(','),
        refNo: refLabel,
        summary: `ออกใบเสร็จรับเงินจำนวน ${res.count || selectedIds.length} ใบ | บิลขาย: ${saleNos.join(', ')} | ยอดรวม ${totalAmount.toLocaleString('th-TH')} บาท`,
        afterData: {
          count: res.count || selectedIds.length,
          saleIds: selectedIds,
          saleNos: saleNos,
          receiptNos: receiptNos,
          totalAmount: totalAmount,
          pdfUrl: res.pdfUrl || ''
        }
      });
    }

    let pdfHtml = `<p>ออกใบเสร็จรับเงินจำนวน <b>${res.count}</b> ใบ เรียบร้อยแล้ว</p>`;
    if (res.pdfUrl) {
      pdfHtml += `
        <div class="p-2 bg-light border rounded mb-3 text-start small">
          <strong>ลิงก์เอกสาร PDF:</strong><br>
          <a href="${res.pdfUrl}" target="_blank" class="text-break">${res.pdfUrl}</a>
        </div>
      `;
    }

    Swal.fire({
      title: 'สร้างใบเสร็จสำเร็จ!',
      html: pdfHtml,
      icon: 'success',
      showCancelButton: true,
      confirmButtonText: res.pdfUrl ? 'เปิดดู PDF' : 'ตกลง',
      cancelButtonText: 'ปิด',
      confirmButtonColor: '#005f73'
    }).then(r => {
      if (r.isConfirmed && res.pdfUrl) {
        window.open(res.pdfUrl, '_blank');
      }
      loadUnreceiptedData();
    });
  } else {
    if (typeof writeActivityLog === 'function') {
      await writeActivityLog({
        module: 'RECEIPT',
        functionName: 'handleReceiptResponse',
        action: 'ERROR_CREATE_RECEIPT',
        docId: saleNos.join(','),
        refNo: saleNos.join(', '),
        summary: `ออกใบเสร็จรับเงินไม่สำเร็จ: ${res ? res.message : 'ไม่ทราบสาเหตุ'}`,
        afterData: { saleIds: selectedIds, saleNos: saleNos }
      });
    }
    Swal.fire('เกิดข้อผิดพลาด', res ? res.message : 'ไม่สามารถสร้างใบเสร็จได้', 'error');
  }
}

function fmtNum(n) {
  return (parseFloat(n) || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatDateThai(dateStr) {
  if (!dateStr || dateStr === '-') return '-';
  const parts = String(dateStr).replace(/-/g, '/').split('/');
  if (parts.length === 3) {
    let y = parseInt(parts[0], 10);
    let m = parts[1].padStart(2, '0');
    let d = parts[2].padStart(2, '0');
    if (y < 2400) y += 543;
    return `${d}/${m}/${y}`;
  }
  return dateStr;
}

function sortUnreceiptedTable(columnKey) {
  if (rcpSortColumn === columnKey) {
    rcpSortAsc = !rcpSortAsc;
  } else {
    rcpSortColumn = columnKey;
    rcpSortAsc = true;
  }
  updateSortIcons();
  filterUnreceiptedTable();
}

// 🟢 ฟังก์ชันอัปเดตไอคอนบนหัวตาราง
function updateSortIcons() {
  const columns = ['saleNo', 'date', 'receiptNo', 'buyerName', 'itemType', 'itemName', 'qty', 'unitPrice', 'totalAmount'];
  columns.forEach(col => {
    const iconEl = document.getElementById(`sortIcon_${col}`);
    if (iconEl) {
      if (col === rcpSortColumn) {
        iconEl.className = rcpSortAsc ? 'bi bi-sort-down-alt ms-1 text-primary fw-bold' : 'bi bi-sort-up ms-1 text-primary fw-bold';
      } else {
        iconEl.className = 'bi bi-arrow-down-up ms-1 text-muted small';
      }
    }
  });
}