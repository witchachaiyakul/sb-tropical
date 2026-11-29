// public/js/firestore.js

// 🟢 ตั้งค่า Firebase Project
const firebaseConfig = {
  projectId: "sb-tropical"
};

// เริ่มต้นใช้งาน Firebase ในเบราว์เซอร์
if (!firebase.apps.length) {
  firebase.initializeApp(firebaseConfig);
}

const db = firebase.firestore();

db.settings({
  experimentalAutoDetectLongPolling: false,
  experimentalForceLongPolling: true,
  merge: true
});

// ==================== AUTO FORCE RELOAD ON NEW DEPLOY ====================
const APP_BUILD_VERSION = "29112026_0755"; // 1. เปลี่ยนเลขนี้ในโค้ดก่อน Deploy

if (typeof db !== 'undefined') {
  db.collection('system_config').doc('app_version').onSnapshot((doc) => {
    if (!doc.exists) return;
    const latestVersion = String(doc.data().version || '').trim();
    const reloadKey = `reloaded_for_${latestVersion}`;

    if (latestVersion && latestVersion !== APP_BUILD_VERSION && !sessionStorage.getItem(reloadKey)) {
      console.warn(`🔄 พบอัปเดตระบบใหม่ (${latestVersion}) กำลังรีเฟรชหน้าจอ...`);
      sessionStorage.setItem(reloadKey, 'true'); // กันรีเฟรชซ้ำในแท็บเดิม
      window.location.reload();
    }
  });
}

// ==================== 1. AUTH SYSTEM ====================
async function checkLogin(username, password) {
  try {
    if (!username || !password) {
      return { success: false, message: 'กรุณากรอกชื่อผู้ใช้งานและรหัสผ่าน' };
    }

    const cleanUser = String(username).trim();
    const cleanPass = String(password).trim();

    let userDoc = await db.collection('users').doc(cleanUser).get();
    let userData = null;

    if (userDoc.exists) {
      userData = userDoc.data();
    } else {
      const snapshot = await db.collection('users')
        .where('username', '==', cleanUser)
        .limit(1)
        .get();

      if (!snapshot.empty) {
        userData = snapshot.docs[0].data();
      }
    }

    if (!userData) {
      return { success: false, message: 'ไม่พบชื่อผู้ใช้งานนี้ในระบบ' };
    }

    const storedPassword = String(userData.password || '').trim();
    if (storedPassword !== cleanPass) {
      return { success: false, message: 'รหัสผ่านไม่ถูกต้อง' };
    }

    return {
      success: true,
      token: `token_${Date.now()}_${cleanUser}`,
      user: {
        username: userData.username || cleanUser,
        name: userData.name || cleanUser,
        role: userData.role || 'staff'
      }
    };
  } catch (err) {
    console.error("❌ Firestore Error:", err);
    return { success: false, message: 'เกิดข้อผิดพลาดในการเชื่อมต่อ Firestore: ' + err.message };
  }
}

// ==================== 2. BUYERS SYSTEM (Collection: 'buyer') ====================
async function getBuyers() {
  try {
    const snapshot = await db.collection('buyer').get();
    const buyers = [];
    snapshot.forEach(doc => {
      const data = doc.data();
      const shortName = data.name || '';
      const fullName = data.fullname || '';
      if (shortName || fullName) {
        buyers.push({
          id: doc.id,
          name: shortName,
          fullname: fullName,
          taxid: data.taxid || '',
          address: data.address || '',
          salesSummary: data.salesSummary || null
        });
      }
    });

    // เรียงลำดับชื่อตามภาษาไทย
    buyers.sort((a, b) => (a.name || a.fullname).localeCompare((b.name || b.fullname), 'th'));
    return { success: true, data: buyers };
  } catch (err) {
    console.error("❌ Error fetching buyers:", err);
    return { success: false, message: err.message, data: [] };
  }
}

async function saveBuyerRecord(payload) {
  try {
    const docRef = await db.collection('buyer').add({
      name: payload.name || '',
      fullname: payload.fullname || '',
      taxid: payload.taxid || '',
      address: payload.address || '',
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });
    return { success: true, id: docRef.id, message: 'บันทึกรายชื่อผู้ซื้อเรียบร้อยแล้ว' };
  } catch (err) {
    console.error("❌ Error saving buyer:", err);
    return { success: false, message: err.message };
  }
}



// ==================== 3. UNIFIED PERIOD & NUMBER TRACKER ====================
function parseDocPeriod(dateStr, docPrefix = 'SB') {
  let dateObj = null;

  if (dateStr instanceof Date && !isNaN(dateStr.getTime())) {
    dateObj = dateStr;
  } else if (dateStr && typeof dateStr.toDate === 'function') {
    // รองรับ Firestore Timestamp
    dateObj = dateStr.toDate();
  } else if (dateStr && typeof dateStr === 'object' && dateStr.seconds) {
    // รองรับ Plain Timestamp Object
    dateObj = new Date(dateStr.seconds * 1000);
  } else if (dateStr) {
    const cleanStr = String(dateStr).trim().split('T')[0].split(' ')[0];
    const parts = cleanStr.split(/[\/\-\.]/);

    if (parts.length === 3) {
      let p0 = parseInt(parts[0], 10);
      let p1 = parseInt(parts[1], 10);
      let p2 = parseInt(parts[2], 10);

      if (!isNaN(p0) && !isNaN(p1) && !isNaN(p2)) {
        let y, m, d;
        if (parts[0].length === 4) {
          // รูปแบบ YYYY/MM/DD
          y = p0 > 2400 ? p0 - 543 : p0;
          m = p1 - 1;
          d = p2;
        } else {
          // รูปแบบ DD/MM/YYYY หรือ DD/MM/YY
          d = p0;
          m = p1 - 1;
          if (p2 < 100) {
            // แปลงปี 2 หลัก (เช่น 69 -> 2569 -> 2026 หรือ 26 -> 2026)
            const fullYear = 2500 + p2;
            y = fullYear > 2400 ? fullYear - 543 : 2000 + p2;
          } else {
            y = p2 > 2400 ? p2 - 543 : p2;
          }
        }
        dateObj = new Date(y, m, d);
      }
    }
  }

  if (!dateObj || isNaN(dateObj.getTime())) {
    console.warn('⚠️ parseDocPeriod พบค่าวันที่ไม่มาตรฐาน ใช้เวลาปัจจุบันแทน:', dateStr);
    dateObj = new Date();
  }

  const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
  const yyyy = String(dateObj.getFullYear());
  const yyBE = String(dateObj.getFullYear() + 543).slice(-2);

  return {
    stdDate: `${yyyy}/${mm}/${String(dateObj.getDate()).padStart(2, '0')}`,
    docIdMMYYYY: `${mm}${yyyy}`,           // เช่น "112026"
    sortKeyYYYYMM: Number(`${yyyy}${mm}`), // เช่น 202611
    prefix: `${docPrefix}${mm}${yyBE}`     // เช่น "SB1169", "SBEXP1169", "SBBS1169", "SBCE1169"
  };
}

function parseSalePeriod(dateStr) { return parseDocPeriod(dateStr, 'SB'); }
function parseBillPeriod(dateStr) { return parseDocPeriod(dateStr, 'SBBS'); }

async function getNextSaleNo(dateStr) {
  try {
    const target = parseDocPeriod(dateStr, 'SB');
    let trackerDoc;

    try {
      trackerDoc = await db.collection('sales_no').doc(target.docIdMMYYYY).get();
    } catch (netErr) {
      // หากเกิด client is offline ให้กระตุ้นการเชื่อมต่อใหม่แล้วลองอีกครั้ง
      if (String(netErr.message).includes('offline')) {
        await db.enableNetwork();
        trackerDoc = await db.collection('sales_no').doc(target.docIdMMYYYY).get();
      } else {
        throw netErr;
      }
    }

    let lastNumber = 0;

    if (trackerDoc.exists) {
      lastNumber = Number(trackerDoc.data().last_number || 0);
    } else {
      const snapshot = await db.collection('sales_records')
        .where('saleNo', '>=', target.prefix + '-')
        .where('saleNo', '<=', target.prefix + '-\uf8ff')
        .get();

      snapshot.forEach(doc => {
        const sNo = String(doc.data().saleNo || '');
        const numPart = parseInt(sNo.replace(target.prefix + '-', ''), 10);
        if (!isNaN(numPart) && numPart > lastNumber) lastNumber = numPart;
      });
    }

    const nextNumber = lastNumber + 1;
    const fullSaleNo = `${target.prefix}-${String(nextNumber).padStart(4, '0')}`;

    return {
      success: true,
      saleNo: fullSaleNo,
      prefix: target.prefix,
      number: nextNumber,
      trackerDocId: target.docIdMMYYYY
    };
  } catch (err) {
    console.error("❌ Error in getNextSaleNo:", err);
    return { success: false, message: 'ไม่สามารถเชื่อมต่อฐานข้อมูลได้ กรุณาตรวจสอบอินเทอร์เน็ต (' + err.message + ')' };
  }
}

async function updateSalesNoTracker(prefix, number, trackerDocId) {
  try {
    let docKey = trackerDocId;
    if (!docKey && prefix && prefix.length === 6) {
      const mm = prefix.slice(2, 4);
      const yyyy = String(2500 + parseInt(prefix.slice(4, 6), 10) - 543);
      docKey = `${mm}${yyyy}`;
    }
    if (!docKey) return;

    await db.collection('sales_no').doc(docKey).set({
      last_prefix: prefix,
      last_number: number,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
  } catch (e) {
    console.error("❌ Error updateSalesNoTracker:", e);
  }
}

// ==================== 4. SALES SYSTEM (Collection: 'sales_records') ====================
async function saveSaleRecord(data) {
  try {
    if (!data) return { success: false, message: 'ไม่พบข้อมูลที่ส่งมาบันทึก' };

    const isUpdate = !!data.docId;
    const safeNum = (val) => { const n = parseFloat(val); return isNaN(n) ? 0 : n; };
    const safeInt = (val, defaultVal) => { const n = parseInt(val, 10); return isNaN(n) ? (defaultVal || 0) : n; };

    const targetPeriod = parseDocPeriod(data.date, 'SB');
    const formattedDate = targetPeriod.stdDate;

    let initialLastNumber = 0;
    if (!isUpdate) {
      const nextInfo = await getNextSaleNo(formattedDate);
      if (!nextInfo || !nextInfo.success) {
        return { success: false, message: 'ไม่สามารถสร้างเลขที่ใบขายได้' };
      }
      initialLastNumber = nextInfo.number - 1;
    }

    const basePayload = {
      date: formattedDate,
      buyerName: data.buyerName || '',
      itemType: data.itemType || 'น้ำมัน',
      itemName: data.itemName || '',
      pricePerLiter: safeNum(data.pricePerLiter),
      liters: safeNum(data.liters),
      qty: safeNum(data.qty),
      unitPrice: safeNum(data.unitPrice),
      precision: safeInt(data.precision, 2),
      totalAmount: safeNum(data.totalAmount),
      paymentType: data.paymentType || 'เงินสด',
      paymentStatus: data.paymentType === 'เงินเชื่อ' ? 'unpaid' : 'paid',
      remarks: data.remarks || '',
      recordedBy: data.recordedBy || (window.currentUser ? window.currentUser.username : 'system'),
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    };

    let finalSaleNo = data.saleNo || '';
    let finalDocId = isUpdate ? String(data.docId).trim() : '';
    let oldSaleData = null;

    if (!isUpdate) {
      // 🔒 สร้างใหม่: ใช้ Transaction จองเลขของเดือนนั้น + เช็ก docId ห้ามซ้ำ
      const trackerRef = db.collection('sales_no').doc(targetPeriod.docIdMMYYYY);

      await db.runTransaction(async (transaction) => {
        const trackerDoc = await transaction.get(trackerRef);
        let currentNum = initialLastNumber;
        if (trackerDoc.exists) {
          currentNum = Number(trackerDoc.data().last_number || 0);
        }

        let candidateNum = currentNum + 1;
        let candidateSaleNo = '';
        let candidateDocId = '';
        let saleRef = null;

        while (true) {
          candidateSaleNo = `${targetPeriod.prefix}-${String(candidateNum).padStart(4, '0')}`;
          candidateDocId = candidateSaleNo.replace(/\//g, "-");
          saleRef = db.collection('sales_records').doc(candidateDocId);

          const existingSale = await transaction.get(saleRef);
          if (!existingSale.exists) break;
          candidateNum++;
        }

        const newPayload = {
          ...basePayload,
          saleNo: candidateSaleNo,
          receiptNo: data.receiptNo || '',
          createdAt: firebase.firestore.FieldValue.serverTimestamp(),
          isBilled: false,
          isReceiptIssued: false
        };

        transaction.set(saleRef, newPayload);
        transaction.set(trackerRef, {
          last_prefix: targetPeriod.prefix,
          last_number: candidateNum,
          updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });

        finalSaleNo = candidateSaleNo;
        finalDocId = candidateDocId;
      });
    } else {
      // 🔒 แก้ไข: ใช้ .update() เท่านั้น และห้ามเขียนทับ saleNo / isBilled / isReceiptIssued เดิม
      if (!finalDocId) return { success: false, message: 'รหัสเอกสาร (docId) ไม่ถูกต้อง' };

      const docRef = db.collection('sales_records').doc(finalDocId);
      const oldSnap = await docRef.get();
      if (!oldSnap.exists) {
        return { success: false, message: `ไม่พบเอกสาร ${finalDocId} ที่ต้องการแก้ไข` };
      }

      oldSaleData = oldSnap.data();
      finalSaleNo = oldSaleData.saleNo || finalDocId; // ล็อกเลขที่บิลตามต้นฉบับในฐานข้อมูล

      await docRef.update(basePayload);
    }

    // ⛽ ตัดสต็อกน้ำมัน (ส่ง oldSaleData ไปด้วยเพื่อให้คืนสต็อกเดิมก่อนหากเปลี่ยนวันที่หรือชนิดน้ำมัน)
    const finalPayload = { ...basePayload, saleNo: finalSaleNo, docId: finalDocId };
    if (typeof updateStockOnFuelSale === 'function') {
      try {
        await updateStockOnFuelSale(finalPayload, isUpdate, oldSaleData);
      } catch (stockErr) {
        console.warn("⚠️ บันทึกรายการขายสำเร็จ แต่ตัดสต็อกน้ำมันผิดพลาด:", stockErr);
      }
    }

    // 👤 อัปเดตยอดขายสะสมของลูกค้า
    if (data.buyerName && typeof updateBuyerSalesSummary === 'function') {
      try {
        await updateBuyerSalesSummary(
          data.buyerName,
          finalPayload.itemName,
          safeNum(finalPayload.liters || finalPayload.qty),
          safeNum(finalPayload.totalAmount),
          isUpdate
        );
      } catch (buyerErr) {
        console.warn("⚠️ บันทึกรายการขายสำเร็จ แต่อัปเดตยอดสะสมลูกค้าผิดพลาด:", buyerErr);
      }
    }

    return { success: true, message: 'บันทึกสำเร็จ', saleNo: finalSaleNo, docId: finalDocId };
  } catch (err) {
    console.error("❌ Error in saveSaleRecord:", err);
    return { success: false, message: err.message };
  }
}

async function getSalesRecordsRange(startDateStr, endDateStr) {
  try {
    // ฟังก์ชันช่วยแปลงวันที่ทุกรูปแบบ (YYYY-MM-DD, DD/MM/YYYY, พ.ศ., Timestamp) เป็น YYYY/MM/DD ค.ศ.
    const normalizeDate = (val) => {
      if (!val) return "";
      if (typeof val.toDate === 'function') {
        const d = val.toDate();
        return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
      }
      const str = String(val).trim().split('T')[0].split(' ')[0];
      const parts = str.split(/[\/\-\.]/);
      if (parts.length === 3) {
        let y, m, d;
        if (parts[0].length === 4) {
          y = parseInt(parts[0], 10);
          m = parts[1].padStart(2, '0');
          d = parts[2].padStart(2, '0');
        } else {
          d = parts[0].padStart(2, '0');
          m = parts[1].padStart(2, '0');
          y = parseInt(parts[2], 10);
        }
        if (y > 2400) y -= 543;
        return `${y}/${m}/${d}`;
      }
      return str;
    };

    const startFormatted = normalizeDate(startDateStr);
    const endFormatted = normalizeDate(endDateStr);

    const snapshot = await db.collection('sales_records').get();
    const records = [];

    snapshot.forEach(doc => {
      const f = doc.data();
      const stdDate = normalizeDate(f.date);

      if (startFormatted && stdDate < startFormatted) return;
      if (endFormatted && stdDate > endFormatted) return;

      records.push({
        id: doc.id,
        saleNo: f.saleNo || '',
        receiptNo: f.receiptNo || '',
        date: stdDate || f.date || '',
        buyerName: f.buyerName || '',
        itemType: f.itemType || 'น้ำมัน',
        itemName: f.itemName || '',
        pricePerLiter: Number(f.pricePerLiter || 0),
        liters: Number(f.liters || 0),
        qty: Number(f.qty || 0),
        unitPrice: Number(f.unitPrice || 0),
        precision: f.precision !== undefined ? Number(f.precision) : 2,
        totalAmount: Number(f.totalAmount || 0),
        paymentType: f.paymentType || 'เงินสด',
        paymentStatus: f.paymentStatus || (f.paymentType === 'เงินเชื่อ' ? 'unpaid' : 'paid'),
        isBilled: f.isBilled || false,
        isReceiptIssued: f.isReceiptIssued || false,
        remarks: f.remarks || ''
      });
    });

    records.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    return { success: true, data: records };
  } catch (err) {
    console.error("❌ Error in getSalesRecordsRange:", err);
    return { success: false, message: err.message, data: [] };
  }
}

async function deleteSaleRecord(docId) {
  try {
    const docRef = db.collection('sales_records').doc(docId);
    const docSnap = await docRef.get();
    if (!docSnap.exists) return { success: false, message: 'ไม่พบรายการขาย' };

    const saleData = docSnap.data();

    // ลบเอกสารรายการขายหลัก
    await docRef.delete();

    // ⛽ คืนสต็อกน้ำมันย้อนกลับ
    const fuelDocId = getFuelDocId(saleData.itemName || saleData.itemType);
    const liters = Number(saleData.liters || saleData.qty || 0);
    if (fuelDocId && liters > 0) {
      await reverseStockOnFuelSale(saleData);
    }

    return { success: true, message: 'ลบรายการและปรับปรุงสต็อกเรียบร้อย' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ==================== 5. BUYER SALES SUMMARY HELPER ====================
async function updateBuyerSalesSummary(buyerName, itemName, liters, totalAmount, isUpdate) {
  try {
    if (!buyerName || liters <= 0) return;

    const nameLower = String(itemName).toLowerCase();
    let oilKey = "";
    if (nameLower.indexOf("95") !== -1) {
      oilKey = "95";
    } else if (nameLower.indexOf("ดีเซล") !== -1 || nameLower.indexOf("diesel") !== -1) {
      oilKey = "diesel";
    }

    if (!oilKey) return;

    const buyersRes = await getBuyers();
    if (!buyersRes.success || !buyersRes.data || buyersRes.data.length === 0) return;

    const targetBuyer = buyersRes.data.find(b => 
      (b.name && b.name.trim() === buyerName.trim()) || 
      (b.fullname && b.fullname.trim() === buyerName.trim())
    );

    if (!targetBuyer || !targetBuyer.id) {
      console.warn("⚠️ ไม่พบข้อมูลลูกค้าชื่อ:", buyerName);
      return;
    }

    const docRef = db.collection('buyer').doc(targetBuyer.id);
    const docSnap = await docRef.get();

    let currentSummary = {
      "95": { totalLiters: 0, totalAmount: 0 },
      "diesel": { totalLiters: 0, totalAmount: 0 }
    };

    if (docSnap.exists) {
      const data = docSnap.data();
      if (data.salesSummary) {
        if (data.salesSummary["95"]) {
          currentSummary["95"].totalLiters = Number(data.salesSummary["95"].totalLiters || 0);
          currentSummary["95"].totalAmount = Number(data.salesSummary["95"].totalAmount || 0);
        }
        if (data.salesSummary["diesel"]) {
          currentSummary["diesel"].totalLiters = Number(data.salesSummary["diesel"].totalLiters || 0);
          currentSummary["diesel"].totalAmount = Number(data.salesSummary["diesel"].totalAmount || 0);
        }
      }
    }

    if (!isUpdate) {
      currentSummary[oilKey].totalLiters += liters;
      currentSummary[oilKey].totalAmount += totalAmount;
    }

    const updatePayload = {
      salesSummary: {
        "95": {
          totalLiters: currentSummary["95"].totalLiters,
          totalAmount: currentSummary["95"].totalAmount,
          lastUpdated: firebase.firestore.FieldValue.serverTimestamp()
        },
        "diesel": {
          totalLiters: currentSummary["diesel"].totalLiters,
          totalAmount: currentSummary["diesel"].totalAmount,
          lastUpdated: firebase.firestore.FieldValue.serverTimestamp()
        }
      }
    };

    await docRef.set(updatePayload, { merge: true });
    console.log("✅ อัปเดต salesSummary ของ", buyerName, "สำเร็จ!");
  } catch (err) {
    console.error("❌ Error in updateBuyerSalesSummary:", err);
  }
}

// =================================================================
// ⛽ OIL STOCK ENGINE (HYBRID SUMMARY SYSTEM - EXACT MATCH WITH GAS)
// =================================================================
function toStandardYYYYMMDD(raw) {
  if (!raw) return "";
  let str = String(raw).trim();
  if (str.includes('T')) str = str.split('T')[0];
  str = str.replace(/-/g, '/').replace(/\./g, '/');
  const parts = str.split('/');
  if (parts.length === 3) {
    let p0 = parseInt(parts[0], 10);
    let p1 = parseInt(parts[1], 10);
    let p2 = parseInt(parts[2], 10);
    if (parts[0].length === 4) { // YYYY/MM/DD
      let yr0 = p0 > 2400 ? (p0 - 543) : p0;
      return `${yr0}/${String(p1).padStart(2, '0')}/${String(p2).padStart(2, '0')}`;
    }
    if (parts[2].length === 4) { // DD/MM/YYYY
      let yr2 = p2 > 2400 ? (p2 - 543) : p2;
      return `${yr2}/${String(p1).padStart(2, '0')}/${String(p0).padStart(2, '0')}`;
    }
  }
  return str;
}

function safeDocId(noStr) {
  return String(noStr || '').trim().replace(/\//g, '-');
}

function getFuelDocId(itemName) {
  const name = String(itemName || '').toLowerCase();
  if (name === '95' || name.includes('95') || name.includes('แก๊สโซฮอล์') || name.includes('เบนซิน')) {
    return '95';
  } else if (name.includes('ดีเซล') || name.includes('diesel')) {
    return 'diesel';
  }
  return null;
}

// 1. ดึงข้อมูลสต็อกน้ำมันสำหรับแสดงการ์ดสรุปผล
async function getOilStockData(targetDate) {
  const STOCK_START_DATE = "2026/10/20"; // 👈 กำหนดวันเริ่มต้นนับสต็อก (ห้ามคำนวณก่อนหน้านี้)
  const zeroSummary = {
    initialStock: 0,
    totalIn: 0,
    totalOut: 0,
    cashSales: 0,
    totalSales: 0,
    currentStock: 0
  };

  try {
    const now = new Date();
    const localTodayStr = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}/${String(now.getDate()).padStart(2, '0')}`;
    const searchDate = targetDate ? toStandardYYYYMMDD(targetDate) : localTodayStr; // YYYY/MM/DD

    const parts = searchDate.split('/');
    if (parts.length < 3) return { success: false, message: "รูปแบบวันที่ไม่ถูกต้อง" };

    // 🛑 ตรวจสอบหากเลือกวันที่ก่อน 2026/10/20 ให้แจ้งเตือนและคืนค่า 0 ทั้งหมด
    if (searchDate < STOCK_START_DATE) {
      return {
        success: false,
        code: "BEFORE_START_DATE",
        message: "นับ stock ตั้งแต่วันที่ 20/10/2569 (2026/10/20)",
        stock95: { ...zeroSummary },
        stockDiesel: { ...zeroSummary }
      };
    }

    const docIdDate = `${parts[0]}-${parts[1]}-${parts[2]}`;
    const normStr = (val) => String(val || '').trim().replace(/-/g, '/');

    async function getSummaryForFuelType(fuelType) {
      const fuelRef = db.collection('oil_stock').doc(fuelType);

      const [parentSnap, dayInSnap, dayOutSnap, impDaySnap, expDaySnap] = await Promise.all([
        fuelRef.get(),
        fuelRef.collection('imports_daily_summaries').doc(docIdDate).get(),
        fuelRef.collection('daily_summaries').doc(docIdDate).get(),
        fuelRef.collection('imports_daily_summaries').get(),
        fuelRef.collection('daily_summaries').get()
      ]);

      // 1. สต็อกตั้งต้น ณ วันที่ 2026/10/20
      const initialStock = parentSnap.exists ? Number(parentSnap.data().initialStock || 0) : 0;

      // 2. ยอดนำเข้า และ ยอดขายออก เฉพาะวันที่เลือก
      const dayIn = dayInSnap.exists ? Number(dayInSnap.data().totalIn || 0) : 0;

      let dayOut = 0, dayCashSales = 0, dayTotalSales = 0;
      if (dayOutSnap.exists) {
        const dData = dayOutSnap.data();
        dayOut = Number(dData.totalOut || 0);
        dayCashSales = Number(dData.cashSales || 0);
        dayTotalSales = Number(dData.totalSales || 0);
      }

      // 3. ยอดนำเข้าสะสม: นับเฉพาะตั้งแต่ 2026/10/20 ถึงวันที่เลือกเท่านั้น
      let cumulativeIn = 0;
      impDaySnap.forEach(doc => {
        const dData = doc.data();
        const dStr = normStr(dData.date || doc.id);
        if (dStr && dStr >= STOCK_START_DATE && dStr <= searchDate) {
          cumulativeIn += Number(dData.totalIn || 0);
        }
      });

      // 4. ยอดขายออกสะสม: นับเฉพาะตั้งแต่ 2026/10/20 ถึงวันที่เลือกเท่านั้น
      let cumulativeOut = 0;
      expDaySnap.forEach(doc => {
        const dData = doc.data();
        const dStr = normStr(dData.date || doc.id);
        if (dStr && dStr >= STOCK_START_DATE && dStr <= searchDate) {
          cumulativeOut += Number(dData.totalOut || 0);
        }
      });

      // 5. ยอดคงเหลือ ณ สิ้นวัน
      const currentStock = initialStock + cumulativeIn - cumulativeOut;

      return {
        initialStock: initialStock,
        totalIn: dayIn,
        totalOut: dayOut,
        cashSales: dayCashSales,
        totalSales: dayTotalSales,
        currentStock: currentStock
      };
    }

    const [stock95Result, stockDieselResult] = await Promise.all([
      getSummaryForFuelType('95'),
      getSummaryForFuelType('diesel')
    ]);

    return {
      success: true,
      stock95: stock95Result,
      stockDiesel: stockDieselResult
    };
  } catch (err) {
    console.error("❌ Error in getOilStockData:", err);
    return { success: false, message: err.message };
  }
}

async function updateSaleSummaries(fuelType, rawDate, liters, cashValue, totalAmount, oldLiters, oldCashValue, oldTotalAmount, isUpdate) {
  try {
    const stdDate = toStandardYYYYMMDD(rawDate);
    if (!stdDate) return;

    const parts = stdDate.split('/');
    if (parts.length < 3) return;

    const year = parts[0], month = parts[1], day = parts[2];
    const dailyDocId = `${year}-${month}-${day}`;
    const dailyDateStr = `${year}/${month}/${day}`;
    const monthlyDocId = `${year}-${month}`;
    const monthlyDateStr = `${year}/${month}`;

    const deltaLiters = isUpdate ? (liters - oldLiters) : liters;
    const deltaCash = isUpdate ? (cashValue - oldCashValue) : cashValue;
    const deltaSales = isUpdate ? (totalAmount - oldTotalAmount) : totalAmount;

    // Daily Summary
    const dailyRef = db.collection('oil_stock').doc(fuelType).collection('daily_summaries').doc(dailyDocId);
    const dailySnap = await dailyRef.get();
    let curDailyOut = 0, curDailyCash = 0, curDailySales = 0, curDailyCount = 0;
    if (dailySnap.exists) {
      const df = dailySnap.data();
      curDailyOut = Number(df.totalOut || 0);
      curDailyCash = Number(df.cashSales || 0);
      curDailySales = Number(df.totalSales || 0);
      curDailyCount = Number(df.recordCount || 0);
    }
    await dailyRef.set({
      date: dailyDateStr,
      fuelType: fuelType,
      totalOut: Math.max(0, curDailyOut + deltaLiters),
      cashSales: Math.max(0, curDailyCash + deltaCash),
      totalSales: Math.max(0, curDailySales + deltaSales),
      recordCount: isUpdate ? curDailyCount : (curDailyCount + 1),
      lastUpdated: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });

    // Monthly Summary
    const monthlyRef = db.collection('oil_stock').doc(fuelType).collection('monthly_summaries').doc(monthlyDocId);
    const monthlySnap = await monthlyRef.get();
    let curMonthlyOut = 0, curMonthlyCash = 0, curMonthlySales = 0, curMonthlyCount = 0;
    if (monthlySnap.exists) {
      const mf = monthlySnap.data();
      curMonthlyOut = Number(mf.totalOut || 0);
      curMonthlyCash = Number(mf.cashSales || 0);
      curMonthlySales = Number(mf.totalSales || 0);
      curMonthlyCount = Number(mf.recordCount || 0);
    }
    await monthlyRef.set({
      month: monthlyDateStr,
      fuelType: fuelType,
      totalOut: Math.max(0, curMonthlyOut + deltaLiters),
      cashSales: Math.max(0, curMonthlyCash + deltaCash),
      totalSales: Math.max(0, curMonthlySales + deltaSales),
      recordCount: isUpdate ? curMonthlyCount : (curMonthlyCount + 1),
      lastUpdated: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
  } catch (err) {
    console.error("❌ Error in updateSaleSummaries:", err);
  }
}

// 3. อัปเดตสต็อกเมื่อทำการขาย (Sale)
async function updateStockOnFuelSale(saleRecord, isUpdate, oldSaleData = null) {
  try {
    if (!saleRecord) return { success: false, message: "ไม่พบข้อมูลรายการ" };

    // กรณีแก้ไข: ให้ถอยสต็อกของรายการเก่าออกก่อนเสมอ (เผื่อเปลี่ยนวันที่ หรือเปลี่ยนชนิดน้ำมัน/ไม่ใช่้น้ำมัน)
    if (isUpdate && oldSaleData) {
      await reverseStockOnFuelSale(oldSaleData);
    }

    const docId = getFuelDocId(saleRecord.itemName || saleRecord.itemType);
    if (!docId) return { success: false, message: "ไม่ใช่รายการน้ำมัน" };

    const liters = Number(saleRecord.liters || saleRecord.qty || 0);
    if (liters <= 0) return { success: false, message: "จำนวนลิตรไม่ถูกต้อง" };

    const rawSaleNo = String(saleRecord.saleNo || saleRecord.docId || '').trim();
    const cleanSaleNo = safeDocId(rawSaleNo);
    const recDate = toStandardYYYYMMDD(saleRecord.date);
    const paymentType = String(saleRecord.paymentType || 'เงินสด').trim();

    const isCash = paymentType.includes('เงินสด');
    const totalAmount = Number(saleRecord.totalAmount || 0);
    const cashValue = isCash ? totalAmount : 0;

    const exportDocRef = db.collection('oil_stock').doc(docId).collection('exports').doc(cleanSaleNo);

    await exportDocRef.set({
      saleNo: rawSaleNo,
      date: recDate,
      liters: liters,
      paymentType: paymentType,
      cash: cashValue,
      amount: totalAmount,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });

    // บวกยอดใหม่เข้าไป (isUpdate = false เพราะถอยยอดเก่าออกไปแล้วด้านบน)
    await updateSaleSummaries(docId, recDate, liters, cashValue, totalAmount, 0, 0, 0, false);
    await updateOilStockParentSummary(docId);

    return { success: true };
  } catch (err) {
    console.error("❌ Error in updateStockOnFuelSale:", err);
    return { success: false, message: err.message };
  }
}

// 4. ย้อนกลับสต็อกเมื่อทำการลบรายการขาย
async function reverseStockOnFuelSale(saleRecord) {
  try {
    const docId = getFuelDocId(saleRecord.itemName || saleRecord.itemType);
    if (!docId) return;

    const cleanSaleNo = safeDocId(saleRecord.saleNo || saleRecord.docId || '');
    const exportDocRef = db.collection('oil_stock').doc(docId).collection('exports').doc(cleanSaleNo);
    const oldSnap = await exportDocRef.get();

    if (!oldSnap.exists) return;

    const oldData = oldSnap.data();
    const oldLiters = Number(oldData.liters || 0);
    const oldCashValue = Number(oldData.cash || 0);
    const oldTotalAmount = Number(oldData.amount || oldData.cash || 0);
    const recDate = oldData.date || saleRecord.date;

    // ลบออกจาก exports
    await exportDocRef.delete();

    // ปรับลดใน summaries (ใส่ delta เป็นค่าลบ)
    await updateSaleSummaries(docId, recDate, 0, 0, 0, oldLiters, oldCashValue, oldTotalAmount, true);
    await updateOilStockParentSummary(docId);
  } catch (err) {
    console.error("❌ Error in reverseStockOnFuelSale:", err);
  }
}

// 5. อัปเดต Sub-collections ยอดซื้อเข้า (imports_daily_summaries & imports_monthly_summaries)
async function updateImportSummaries(fuelType, rawDate, liters, amount, oldLiters, oldAmount, isUpdate) {
  try {
    const stdDate = toStandardYYYYMMDD(rawDate);
    if (!stdDate) return;

    const parts = stdDate.split('/');
    if (parts.length < 3) return;

    const year = parts[0], month = parts[1], day = parts[2];
    const dailyDocId = `${year}-${month}-${day}`;
    const dailyDateStr = `${year}/${month}/${day}`;
    const monthlyDocId = `${year}-${month}`;
    const monthlyDateStr = `${year}/${month}`;

    const deltaLiters = isUpdate ? (liters - oldLiters) : liters;
    const deltaCost = isUpdate ? (amount - oldAmount) : amount;

    // Daily Summary Import
    const dailyRef = db.collection('oil_stock').doc(fuelType).collection('imports_daily_summaries').doc(dailyDocId);
    const dailySnap = await dailyRef.get();
    let curDailyIn = 0, curDailyCost = 0, curDailyCount = 0;
    if (dailySnap.exists) {
      const df = dailySnap.data();
      curDailyIn = Number(df.totalIn || 0);
      curDailyCost = Number(df.totalCost || 0);
      curDailyCount = Number(df.recordCount || 0);
    }
    await dailyRef.set({
      date: dailyDateStr,
      fuelType: fuelType,
      totalIn: Math.max(0, curDailyIn + deltaLiters),
      totalCost: Math.max(0, curDailyCost + deltaCost),
      recordCount: isUpdate ? curDailyCount : (curDailyCount + 1),
      lastUpdated: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });

    // Monthly Summary Import
    const monthlyRef = db.collection('oil_stock').doc(fuelType).collection('imports_monthly_summaries').doc(monthlyDocId);
    const monthlySnap = await monthlyRef.get();
    let curMonthlyIn = 0, curMonthlyCost = 0, curMonthlyCount = 0;
    if (monthlySnap.exists) {
      const mf = monthlySnap.data();
      curMonthlyIn = Number(mf.totalIn || 0);
      curMonthlyCost = Number(mf.totalCost || 0);
      curMonthlyCount = Number(mf.recordCount || 0);
    }
    await monthlyRef.set({
      month: monthlyDateStr,
      fuelType: fuelType,
      totalIn: Math.max(0, curMonthlyIn + deltaLiters),
      totalCost: Math.max(0, curMonthlyCost + deltaCost),
      recordCount: isUpdate ? curMonthlyCount : (curMonthlyCount + 1),
      lastUpdated: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });

  } catch (err) {
    console.error("❌ Error in updateImportSummaries:", err);
  }
}

// 6. อัปเดตสต็อกเมื่อทำการซื้อน้ำมัน (Purchase / Expense)
async function updateStockOnFuelPurchase(expenseRecord, isUpdate, oldExpenseData = null) {
  try {
    if (!expenseRecord) return { success: false, message: "ไม่พบข้อมูลรายการ" };

    // กรณีแก้ไข: ถอยยอดซื้อเดิมออกก่อนเสมอ
    if (isUpdate && oldExpenseData) {
      await reverseStockOnFuelPurchase(oldExpenseData);
    }

    const categoryVal = String(expenseRecord.category || '').trim();
    if (categoryVal !== 'ซื้อน้ำมัน ท่าทอง' && categoryVal !== 'ซื้อน้ำมัน P.C. Siam') {
      return { success: false, message: "ไม่ใช่รายการซื้อน้ำมัน" };
    }

    const docId = getFuelDocId(expenseRecord.itemName || expenseRecord.category);
    if (!docId) return { success: false, message: "ไม่พบชนิดน้ำมัน" };

    const liters = Number(expenseRecord.liters || expenseRecord.qty || 0);
    if (liters <= 0) return { success: false, message: "จำนวนลิตรไม่ถูกต้อง" };

    const rawExpenseNo = String(expenseRecord.expenseNo || expenseRecord.docId || '').trim();
    const cleanExpenseNo = safeDocId(rawExpenseNo);
    const recDate = toStandardYYYYMMDD(expenseRecord.date);
    const pricePerLiter = Number(expenseRecord.pricePerLiter || 0);
    const amount = Number(expenseRecord.amount || expenseRecord.totalWithVat || 0);

    const importDocRef = db.collection('oil_stock').doc(docId).collection('imports').doc(cleanExpenseNo);

    await importDocRef.set({
      expenseNo: rawExpenseNo,
      date: recDate,
      liters: liters,
      pricePerLiter: pricePerLiter,
      amount: amount,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });

    await updateImportSummaries(docId, recDate, liters, amount, 0, 0, false);
    await updateOilStockParentSummary(docId);

    return { success: true };
  } catch (err) {
    console.error("❌ Error in updateStockOnFuelPurchase:", err);
    return { success: false, message: err.message };
  }
}

// 7. คำนวณยอดรวมใหม่ทั้งหมดลงใน Document แม่ (oil_stock/95 หรือ oil_stock/diesel)
async function updateOilStockParentSummary(docId) {
  try {
    const parentRef = db.collection('oil_stock').doc(docId);
    const parentSnap = await parentRef.get();
    let initialStock = 0;
    if (parentSnap.exists) {
      initialStock = Number(parentSnap.data().initialStock || 0);
    }

    let totalIn = 0;
    const impMonthSnap = await db.collection('oil_stock').doc(docId).collection('imports_monthly_summaries').get();
    impMonthSnap.forEach(doc => totalIn += Number(doc.data().totalIn || 0));

    let totalOut = 0;
    const expMonthSnap = await db.collection('oil_stock').doc(docId).collection('monthly_summaries').get();
    expMonthSnap.forEach(doc => totalOut += Number(doc.data().totalOut || 0));

    const currentStock = initialStock + totalIn - totalOut;

    await parentRef.set({
      fuelType: docId,
      initialStock: initialStock,
      totalIn: totalIn,
      totalOut: totalOut,
      currentStock: currentStock,
      lastUpdated: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });

  } catch (err) {
    console.error("❌ Error in updateOilStockParentSummary:", err);
  }
}

// 8. ตั้งค่าและบันทึกสต็อกตั้งต้น (Initial Stock)
async function setInitialOilStock(initial95, initialDiesel) {
  try {
    const stockCurrentRes = await getOilStockData();
    const in95 = stockCurrentRes.stock95 ? stockCurrentRes.stock95.totalIn : 0;
    const out95 = stockCurrentRes.stock95 ? stockCurrentRes.stock95.totalOut : 0;
    const inDiesel = stockCurrentRes.stockDiesel ? stockCurrentRes.stockDiesel.totalIn : 0;
    const outDiesel = stockCurrentRes.stockDiesel ? stockCurrentRes.stockDiesel.totalOut : 0;

    const init95Num = Number(initial95) || 0;
    const initDieselNum = Number(initialDiesel) || 0;

    await updateOilStockParentSummaryWithInitial("95", init95Num);
    await updateOilStockParentSummaryWithInitial("diesel", initDieselNum);

    return { success: true, message: "บันทึกสต็อกตั้งต้นเรียบร้อยแล้ว" };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

async function updateOilStockParentSummaryWithInitial(docId, initialStockVal) {
  const parentRef = db.collection('oil_stock').doc(docId);
  await parentRef.set({
    fuelType: docId,
    initialStock: initialStockVal,
    lastUpdated: firebase.firestore.FieldValue.serverTimestamp()
  }, { merge: true });

  await updateOilStockParentSummary(docId);
}

// ==================== BILLING SYSTEM HELPERS ====================

// 🟢 1. ดึงรายการขายเงินเชื่อที่ยังไม่ได้ออกใบวางบิล (isBilled != true)
async function getUnpaidSalesRecords(startDateStr, endDateStr, buyerFilter = 'ALL') {
  try {
    const startFormatted = startDateStr ? toStandardYYYYMMDD(startDateStr) : "";
    const endFormatted = endDateStr ? toStandardYYYYMMDD(endDateStr) : "";

    // 🟢 เติม .orderBy('date', 'desc') เพื่อให้ match กับ Index (isBilled ↑, date ↓) บน Firebase Console
    let query = db.collection('sales_records')
      .where('isBilled', '==', false)
      .orderBy('date', 'desc');

    if (startFormatted) query = query.where('date', '>=', startFormatted);
    if (endFormatted) query = query.where('date', '<=', endFormatted);

    const snapshot = await query.limit(3000).get();
    const records = [];

    snapshot.forEach(doc => {
      const data = doc.data();
      const pType = String(data.paymentType || '').trim();
      const pStatus = String(data.paymentStatus || '').toLowerCase();

      // กรองเฉพาะรายการที่เป็นเงินเชื่อ หรือสถานะยังไม่ชำระ (unpaid)
      const isUnpaid = (pType === 'เงินเชื่อ' || pStatus === 'unpaid');

      if (isUnpaid) {
        if (buyerFilter === 'ALL' || (data.buyerName && data.buyerName.trim() === buyerFilter.trim())) {
          records.push({ id: doc.id, ...data });
        }
      }
    });

    return { success: true, data: records };
  } catch (err) {
    console.error("❌ Error in getUnpaidSalesRecords:", err);
    return { success: false, message: err.message, data: [] };
  }
}

// 🟢 2. ดึงข้อมูลลูกค้าตามชื่อ (สำหรับใส่ใน Modal Preview)
async function getBuyerByName(buyerName) {
  try {
    if (!buyerName) return { success: false, data: {} };
    const cleanName = String(buyerName).trim();
    
    const snap = await db.collection('buyer').where('name', '==', cleanName).limit(1).get();
    if (!snap.empty) {
      return { success: true, data: snap.docs[0].data() };
    }

    const snapFull = await db.collection('buyer').where('fullname', '==', cleanName).limit(1).get();
    if (!snapFull.empty) {
      return { success: true, data: snapFull.docs[0].data() };
    }

    return { success: true, data: { name: cleanName, fullname: cleanName, taxid: '-', address: '-' } };
  } catch (err) {
    return { success: false, message: err.message, data: {} };
  }
}

// 🟢 3. รันเลขที่ใบวางบิลถัดไปแยกตามเดือน (Doc: 'bill_no/{mmyyyy}') รองรับย้อนหลังข้ามเดือน
async function getNextBillNo(dateStr) {
  try {
    const target = parseBillPeriod(dateStr);
    const trackerDoc = await db.collection('bill_no').doc(target.docIdMMYYYY).get();

    let lastNumber = 0;

    if (trackerDoc.exists) {
      // กรณีมีตัวนับของเดือนนี้อยู่แล้ว -> อ่านแค่ 1 Doc
      lastNumber = Number(trackerDoc.data().last_number || 0);
    } else {
      // กรณียังไม่มีตัวนับของเดือนนี้ -> สแกนหาเลขสูงสุดที่มีอยู่จริงใน billing_notes ของเดือนนั้นมาตั้งต้นอัตโนมัติ
      const snapshot = await db.collection('billing_notes')
        .where('billNo', '>=', target.prefix + '-')
        .where('billNo', '<=', target.prefix + '-\uf8ff')
        .get();

      snapshot.forEach(doc => {
        const bNo = String(doc.data().billNo || '');
        const numPart = parseInt(bNo.replace(target.prefix + '-', ''), 10);
        if (!isNaN(numPart) && numPart > lastNumber) {
          lastNumber = numPart;
        }
      });
    }

    const nextNumber = lastNumber + 1;
    const billNo = `${target.prefix}-${String(nextNumber).padStart(4, '0')}`;

    return {
      success: true,
      billNo: billNo,
      prefix: target.prefix,
      number: nextNumber,
      trackerDocId: target.docIdMMYYYY
    };
  } catch (err) {
    console.error("❌ Error in getNextBillNo:", err);
    return { success: false, message: err.message, billNo: 'SBBS-0001' };
  }
}

// 🟢 4. ยืนยันออกใบวางบิล (บันทึกลง collection 'billing_notes' และอัปเดตสถานะ isBilled = true)
async function confirmBilling(saleIds, billDateStr, billingData) {
  try {
    if (!Array.isArray(saleIds) || saleIds.length === 0) {
      return { success: false, message: 'กรุณาเลือกอย่างน้อย 1 รายการ' };
    }

    const targetPeriod = parseBillPeriod(billDateStr);
    const nextInfo = await getNextBillNo(billDateStr);
    if (!nextInfo || !nextInfo.success) {
      return { success: false, message: 'ไม่สามารถสร้างเลขที่ใบวางบิลได้' };
    }
    const initialLastNumber = nextInfo.number - 1;

    const trackerRef = db.collection('bill_no').doc(targetPeriod.docIdMMYYYY);
    let finalBillNo = '';

    // 🔒 1. ใช้ Transaction จองเลขใบวางบิลของเดือนนั้น + บันทึกใบวางบิลพร้อมกัน (กันชนซ้ำ 100%)
    await db.runTransaction(async (transaction) => {
      const trackerDoc = await transaction.get(trackerRef);
      let currentNum = initialLastNumber;
      if (trackerDoc.exists) {
        currentNum = Number(trackerDoc.data().last_number || 0);
      }

      let candidateNum = currentNum + 1;
      let candidateBillNo = '';
      let candidateDocId = '';
      let billRef = null;

      // วนเช็กใน billing_notes เพื่อให้แน่ใจว่าเลขนี้ยังไม่ถูกใช้จริง
      while (true) {
        candidateBillNo = `${targetPeriod.prefix}-${String(candidateNum).padStart(4, '0')}`;
        candidateDocId = candidateBillNo.replace(/\//g, "-");
        billRef = db.collection('billing_notes').doc(candidateDocId);

        const existingBill = await transaction.get(billRef);
        if (!existingBill.exists) {
          break;
        }
        candidateNum++;
      }

      const payload = {
        billNo: candidateBillNo,
        billDate: billDateStr,
        buyerName: billingData.buyerName || '-',
        buyerTaxId: billingData.buyerTaxId || '-',
        buyerAddress: billingData.buyerAddress || '-',
        buyerRemark: billingData.buyerRemark || '-',
        subtotal: Number(billingData.subtotal || 0),
        vatAmount: Number(billingData.vatAmount || 0),
        grandTotal: Number(billingData.grandTotal || 0),
        saleIds: saleIds,
        saleNos: billingData.saleNos || [],
        saleNosSummary: (billingData.saleNos || []).join(', '),
        status: 'ISSUED',
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      };

      transaction.set(billRef, payload);
      transaction.set(trackerRef, {
        last_prefix: targetPeriod.prefix,
        last_number: candidateNum,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      }, { merge: true });

      finalBillNo = candidateBillNo;
    });

    // 🔄 2. อัปเดตรายการขายใน sales_records ว่าถูกวางบิลแล้ว
    const batch = db.batch();
    saleIds.forEach(id => {
      const ref = db.collection('sales_records').doc(String(id));
      batch.update(ref, {
        isBilled: true,
        billNo: finalBillNo,
        billDate: billDateStr,
        billedAt: firebase.firestore.FieldValue.serverTimestamp()
      });
    });
    await batch.commit();

    return { success: true, billNo: finalBillNo, message: 'ออกใบวางบิลสำเร็จ' };
  } catch (err) {
    console.error("❌ Error in confirmBilling:", err);
    return { success: false, message: err.message };
  }
}

// 🟢 5. ค้นหาเอกสารใบวางบิลจาก collection 'billing_notes'
async function searchBillingNotes(billNoQuery = '') {
  try {
    const cleanQuery = String(billNoQuery || '').trim();
    const results = [];

    if (cleanQuery) {
      // ค้นหาจาก Document ID โดยตรงก่อน (เช่น /billing_notes/SBBS1069-0004)
      const docId = cleanQuery.replace(/\//g, '-');
      const docSnap = await db.collection('billing_notes').doc(docId).get();

      if (docSnap.exists) {
        results.push({ id: docSnap.id, ...docSnap.data() });
      } else {
        // กรณีค้นหาแบบระบุเลขบางส่วน (Prefix)
        const querySnap = await db.collection('billing_notes')
          .where('billNo', '>=', cleanQuery)
          .where('billNo', '<=', cleanQuery + '\uf8ff')
          .limit(50)
          .get();

        querySnap.forEach(doc => {
          results.push({ id: doc.id, ...doc.data() });
        });
      }
    } else {
      // หากไม่ระบุคำค้นหา ให้ดึงรายการใบวางบิลล่าสุด 50 รายการ
      const snap = await db.collection('billing_notes')
        .orderBy('createdAt', 'desc')
        .limit(50)
        .get();

      snap.forEach(doc => {
        results.push({ id: doc.id, ...doc.data() });
      });
    }

    return { success: true, data: results };
  } catch (err) {
    console.error('❌ Error in searchBillingNotes:', err);
    return { success: false, message: err.message, data: [] };
  }
}

// 🟢 6. ลบใบวางบิลใน /billing_notes/ และคืนค่าฟิลด์ใน /sales_records/
async function revertBillingNoteForEdit(billNo) {
  try {
    if (!billNo) {
      return { success: false, message: 'ไม่พบเลขที่ใบวางบิล' };
    }

    const docId = String(billNo).trim().replace(/\//g, '-');
    const billRef = db.collection('billing_notes').doc(docId);
    const billSnap = await billRef.get();

    if (!billSnap.exists) {
      return { success: false, message: `ไม่พบข้อมูลใบวางบิลเลขที่ ${billNo}` };
    }

    const billData = billSnap.data();
    const saleNos = Array.isArray(billData.saleNos) ? billData.saleNos : [];
    const saleIds = Array.isArray(billData.saleIds) ? billData.saleIds : [];

    // รวมรายการอ้างอิงเอกสารทั้งหมดใน sales_records
    const targetRefsMap = new Map();

    // 1) ตรวจสอบจาก saleNos (เช่น "SB1069-0002")
    for (const sNo of saleNos) {
      const cleanSaleNo = String(sNo).trim();
      if (!cleanSaleNo) continue;

      const directRef = db.collection('sales_records').doc(cleanSaleNo.replace(/\//g, '-'));
      const directSnap = await directRef.get();

      if (directSnap.exists) {
        targetRefsMap.set(directSnap.id, directRef);
      } else {
        // กรณี Document ID ไม่ตรงกับ saleNo ให้ค้นหาจากฟิลด์ saleNo
        const qSnap = await db.collection('sales_records')
          .where('saleNo', '==', cleanSaleNo)
          .get();
        qSnap.forEach(d => targetRefsMap.set(d.id, d.ref));
      }
    }

    // 2) ตรวจสอบเผื่อกรณีมี saleIds เก็บไว้ด้วย
    for (const sId of saleIds) {
      const cleanId = String(sId).trim();
      if (cleanId && !targetRefsMap.has(cleanId)) {
        const ref = db.collection('sales_records').doc(cleanId);
        const snap = await ref.get();
        if (snap.exists) targetRefsMap.set(snap.id, ref);
      }
    }

    // ใช้ WriteBatch เพื่อลบใบวางบิลและอัปเดต sales_records พร้อมกัน
    const batch = db.batch();

    // ลบเอกสารใน /billing_notes/
    batch.delete(billRef);

    // อัปเดตฟิลด์ใน /sales_records/ ทุกรายการที่เกี่ยวข้อง
    targetRefsMap.forEach((docRef) => {
      batch.update(docRef, {
        billDate: "",
        billNo: "",
        isBilled: false
      });
    });

    await batch.commit();

    return {
      success: true,
      buyerName: billData.buyerName || '',
      updatedCount: targetRefsMap.size,
      message: `ยกเลิกใบวางบิล ${billNo} และคืนสถานะรายการขายจำนวน ${targetRefsMap.size} รายการเรียบร้อยแล้ว`
    };
  } catch (err) {
    console.error('❌ Error in revertBillingNoteForEdit:', err);
    return { success: false, message: err.message };
  }
}

// ==================== EXPENSE SYSTEM HELPERS ====================

// 🟢 1. สร้างเลขที่บิลค่าใช้จ่ายถัดไป (เช่น SBEXP1069-0001)
async function getNextExpenseNo(dateStr) {
  try {
    const target = parseDocPeriod(dateStr, 'SBEXP');
    const trackerDoc = await db.collection('expense_no').doc(target.docIdMMYYYY).get();
    let lastNumber = 0;

    if (trackerDoc.exists) {
      lastNumber = Number(trackerDoc.data().last_number || 0);
    } else {
      const snapshot = await db.collection('expense_records')
        .where('expenseNo', '>=', target.prefix + '-')
        .where('expenseNo', '<=', target.prefix + '-\uf8ff')
        .get();

      snapshot.forEach(doc => {
        const eNo = String(doc.data().expenseNo || '');
        const numPart = parseInt(eNo.replace(target.prefix + '-', ''), 10);
        if (!isNaN(numPart) && numPart > lastNumber) lastNumber = numPart;
      });
    }

    const nextNumber = lastNumber + 1;
    const fullExpenseNo = `${target.prefix}-${String(nextNumber).padStart(4, '0')}`;
    return {
      success: true,
      expenseNo: fullExpenseNo,
      prefix: target.prefix,
      number: nextNumber,
      trackerDocId: target.docIdMMYYYY
    };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

async function updateExpenseNoTracker(prefix, number, trackerDocId) {
  try {
    let docKey = trackerDocId;
    if (!docKey && prefix && prefix.length === 9) {
      const mm = prefix.slice(5, 7);
      const yyyy = String(2500 + parseInt(prefix.slice(7, 9), 10) - 543);
      docKey = `${mm}${yyyy}`;
    }
    if (!docKey) return;

    await db.collection('expense_no').doc(docKey).set({
      last_prefix: prefix,
      last_number: number,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
  } catch (e) {
    console.error("Error updating expense tracker:", e);
  }
}

// 🟢 2. บันทึก / แก้ไขรายการค่าใช้จ่าย (expense_records)
async function saveExpenseRecord(data) {
  try {
    if (!data) return { success: false, message: 'ไม่พบข้อมูลที่ส่งมาบันทึก' };

    const isUpdate = !!data.docId;
    const targetPeriod = parseDocPeriod(data.date, 'SBEXP');
    const formattedDate = targetPeriod.stdDate;
    const formattedTransferDate = data.transferDate ? toStandardYYYYMMDD(data.transferDate) : '';

    let initialLastNumber = 0;
    if (!isUpdate) {
      const expNoInfo = await getNextExpenseNo(formattedDate);
      if (!expNoInfo || !expNoInfo.success) {
        return { success: false, message: 'ไม่สามารถสร้างเลขที่ใบค่าใช้จ่ายได้' };
      }
      initialLastNumber = expNoInfo.number - 1;
    }

    const basePayload = {
      date: formattedDate,
      category: data.category || '',
      itemName: data.itemName || '',
      payeeName: data.payeeName || '',
      pricePerLiter: Number(data.pricePerLiter || 0),
      liters: Number(data.liters || 0),
      amount: Number(data.amount || 0),
      amountBeforeVat: Number(data.amountBeforeVat || 0),
      vatAmount: Number(data.vatAmount || 0),
      totalWithVat: Number(data.totalWithVat || 0),
      paymentType: data.paymentType || '',
      transferAccount: data.transferAccount || '',
      transferDate: formattedTransferDate,
      remarks: data.remarks || '',
      recordedBy: data.recordedBy || 'system',
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    };

    let finalExpenseNo = data.expenseNo || '';
    let finalDocId = isUpdate ? String(data.docId).trim() : '';
    let oldExpenseData = null;

    if (!isUpdate) {
      const trackerRef = db.collection('expense_no').doc(targetPeriod.docIdMMYYYY);

      await db.runTransaction(async (transaction) => {
        const trackerDoc = await transaction.get(trackerRef);
        let currentNum = initialLastNumber;
        if (trackerDoc.exists) {
          currentNum = Number(trackerDoc.data().last_number || 0);
        }

        let candidateNum = currentNum + 1;
        let candidateExpNo = '';
        let candidateDocId = '';
        let expRef = null;

        while (true) {
          candidateExpNo = `${targetPeriod.prefix}-${String(candidateNum).padStart(4, '0')}`;
          candidateDocId = candidateExpNo.replace(/\//g, "-");
          expRef = db.collection('expense_records').doc(candidateDocId);

          const existingExp = await transaction.get(expRef);
          if (!existingExp.exists) break;
          candidateNum++;
        }

        const newPayload = {
          ...basePayload,
          expenseNo: candidateExpNo,
          createdAt: firebase.firestore.FieldValue.serverTimestamp(),
          isRequisition: false,
          requisitionNo: '',
          transferNo: ''
        };

        transaction.set(expRef, newPayload);
        transaction.set(trackerRef, {
          last_prefix: targetPeriod.prefix,
          last_number: candidateNum,
          updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });

        finalExpenseNo = candidateExpNo;
        finalDocId = candidateDocId;
      });
    } else {
      if (!finalDocId) return { success: false, message: 'รหัสเอกสาร (docId) ไม่ถูกต้อง' };

      const docRef = db.collection('expense_records').doc(finalDocId);
      const oldSnap = await docRef.get();
      if (!oldSnap.exists) {
        return { success: false, message: `ไม่พบเอกสาร ${finalDocId} ที่ต้องการแก้ไข` };
      }

      oldExpenseData = oldSnap.data();
      finalExpenseNo = oldExpenseData.expenseNo || finalDocId;

      await docRef.update(basePayload);
    }

    // ⛽ อัปเดตสต็อกน้ำมันขาเข้า (รองรับทั้งสร้างใหม่ แก้ไข เปลี่ยนวันที่ และเปลี่ยนชนิดน้ำมัน)
    const finalPayload = { ...basePayload, expenseNo: finalExpenseNo, docId: finalDocId };
    if (typeof updateStockOnFuelPurchase === 'function') {
      try {
        await updateStockOnFuelPurchase(finalPayload, isUpdate, oldExpenseData);
      } catch (stockErr) {
        console.warn("⚠️ บันทึกค่าใช้จ่ายสำเร็จ แต่อัปเดตสต็อกน้ำมันเข้าผิดพลาด:", stockErr);
      }
    }

    return { success: true, message: 'บันทึกสำเร็จ', expenseNo: finalExpenseNo, docId: finalDocId };
  } catch (err) {
    console.error("❌ Error in saveExpenseRecord:", err);
    return { success: false, message: err.message };
  }
}

// 🟢 3. ดึงรายการค่าใช้จ่ายตามช่วงวันที่
async function getExpenseRecordsRange(startDateStr, endDateStr, limitCount = 3000) {
  try {
    const startFormatted = startDateStr ? toStandardYYYYMMDD(startDateStr) : "";
    const endFormatted = endDateStr ? toStandardYYYYMMDD(endDateStr) : "";

    let query = db.collection('expense_records');
    if (startFormatted) query = query.where('date', '>=', startFormatted);
    if (endFormatted) query = query.where('date', '<=', endFormatted);

    const snapshot = await query.limit(limitCount).get();
    const records = [];
    snapshot.forEach(doc => records.push({ id: doc.id, ...doc.data() }));
    records.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    return { success: true, data: records };
  } catch (err) {
    console.error("❌ Error in getExpenseRecordsRange:", err);
    return { success: false, message: err.message, data: [] };
  }
}

// 🟢 4. ลบรายการค่าใช้จ่าย
async function deleteExpenseRecord(docId) {
  try {
    const docRef = db.collection('expense_records').doc(docId);
    const docSnap = await docRef.get();
    if (!docSnap.exists) return { success: false, message: 'ไม่พบรายการค่าใช้จ่าย' };

    const expData = docSnap.data();

    // 1. ลบเอกสารรายการค่าใช้จ่าย
    await docRef.delete();

    // 2. ⛽ หากเป็นรายการซื้อน้ำมัน ให้ลบออกจาก oil_stock และปรับลดยอดสะสมย้อนกลับ
    const category = String(expData.category || '').trim();
    const itemName = String(expData.itemName || '').trim();
    const liters = Number(expData.liters || 0);
    const isFuel = (category.includes('ซื้อน้ำมัน') || itemName.includes('95') || itemName.includes('ดีเซล')) && liters > 0;

    if (isFuel && typeof reverseStockOnFuelPurchase === 'function') {
      await reverseStockOnFuelPurchase(expData);
    }

    return { success: true, message: 'ลบรายการเรียบร้อยแล้ว' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// 🟢 5. จัดการหมวดหมู่ค่าใช้จ่าย (pay_records)
async function getPayRecords() {
  try {
    const snapshot = await db.collection('pay_record').get();
    const records = [];
    snapshot.forEach(doc => {
      const d = doc.data();
      if (d.name) records.push({ id: doc.id, name: d.name });
    });
    records.sort((a, b) => a.name.localeCompare(b.name, 'th'));

    // เพิ่มหมวดตั้งต้นซื้อน้ำมันถ้ายังไม่มีในระบบ
    const defaultCategories = ["ซื้อน้ำมัน ท่าทอง", "ซื้อน้ำมัน P.C. Siam"];
    defaultCategories.forEach(cat => {
      if (!records.some(r => r.name === cat)) {
        records.unshift({ id: cat, name: cat });
      }
    });

    return { success: true, data: records };
  } catch (err) {
    return { success: false, message: err.message, data: [] };
  }
}

async function savePayRecord(payload) {
  try {
    if (!payload || !payload.name) return { success: false, message: 'ระบุชื่อรายการ' };
    const docRef = await db.collection('pay_records').add({
      name: payload.name.trim(),
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });
    return { success: true, id: docRef.id };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// 🟢 6. ดึงรายชื่อบัญชีโอนเงิน (transfer_accounts)
async function getTransferAccounts() {
  try {
    const snapshot = await db.collection('transfer').get();
    const accounts = [];
    snapshot.forEach(doc => {
      const d = doc.data();
      if (d.name) accounts.push({ id: doc.id, name: d.name });
    });

    if (accounts.length === 0) {
      accounts.push({ id: 'scb', name: 'ธนาคารไทยพาณิชย์ (SCB)' });
      accounts.push({ id: 'kbank', name: 'ธนาคารกสิกรไทย (KBANK)' });
      accounts.push({ id: 'cash', name: 'เงินสดหน้าร้าน' });
    }

    return { success: true, data: accounts };
  } catch (err) {
    return { success: false, data: [
      { id: 'scb', name: 'ธนาคารไทยพาณิชย์ (SCB)' },
      { id: 'kbank', name: 'ธนาคารกสิกรไทย (KBANK)' }
    ]};
  }
}

async function reverseStockOnFuelPurchase(expenseRecord) {
  try {
    const itemName = String(expenseRecord.itemName || expenseRecord.category || '').trim();
    let fuelType = null;
    if (itemName.includes('95')) fuelType = '95';
    else if (itemName.includes('ดีเซล') || itemName.toLowerCase().includes('diesel')) fuelType = 'diesel';

    if (!fuelType) return;

    const cleanExpenseNo = safeDocId(expenseRecord.expenseNo);
    const importDocRef = db.collection('oil_stock').doc(fuelType).collection('imports').doc(cleanExpenseNo);
    const oldSnap = await importDocRef.get();

    if (!oldSnap.exists) return;

    const oldData = oldSnap.data();
    const oldLiters = Number(oldData.liters || 0);
    const oldAmount = Number(oldData.amount || 0);
    const recDate = oldData.date || expenseRecord.date;

    // ลบออกจาก imports sub-collection
    await importDocRef.delete();

    // หักลดยอดใน summaries (ใส่ delta เป็นค่าลบ)
    await updateImportSummaries(fuelType, recDate, 0, 0, oldLiters, oldAmount, true);
    await updateOilStockParentSummary(fuelType);
  } catch (err) {
    console.error("❌ Error in reverseStockOnFuelPurchase:", err);
  }
}

// ==================== CLAIM SYSTEM HELPERS (ACCURATE TO LEGACY) ====================

// 🟢 1. ดึงรายการค่าใช้จ่ายสำหรับระบบตั้งเบิกภายใน (ตรงตาม Logic เดิม 100%)
async function getExpenseRecordsForClaim(startDateStr, endDateStr, currentStatus = 'unclaimed') {
  try {
    const startFormatted = startDateStr ? toStandardYYYYMMDD(startDateStr) : "";
    const endFormatted = endDateStr ? toStandardYYYYMMDD(endDateStr) : "";
    const isReqTarget = (currentStatus === 'claimed');

    let query = db.collection('expense_records');
    if (startFormatted) query = query.where('date', '>=', startFormatted);
    if (endFormatted) query = query.where('date', '<=', endFormatted);

    const snapshot = await query.limit(3000).get();
    const records = [];

    snapshot.forEach(doc => {
      const data = doc.data();
      const rawDate = data.date || "";
      const dateStd = toStandardYYYYMMDD(rawDate);

      // กรองช่วงวันที่ซ้ำอีกครั้งเพื่อความถูกต้อง
      if (dateStd && startFormatted && dateStd < startFormatted) return;
      if (dateStd && endFormatted && dateStd > endFormatted) return;

      const claimNoVal = String(data.requisitionNo || data.claimNo || '').trim();
      const isReq = (data.isRequisition === true) || (claimNoVal !== "");

      // กรองสถานะตั้งเบิกตาม Filter
      if (isReqTarget) {
        if (!isReq) return;
      } else {
        if (isReq) return;
      }

      records.push({
        id: doc.id,
        expenseNo: data.expenseNo || data.no || doc.id,
        date: rawDate || "-",
        category: data.category || data.itemName || "ค่าใช้จ่ายทั่วไป",
        description: data.remarks || data.payeeName || "-",
        totalAmount: parseFloat(data.totalWithVat || data.amount || 0),
        isRequisition: isReq,
        claimNo: claimNoVal,
        remarks: data.remarks || ""
      });
    });

    records.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    return { success: true, data: records };
  } catch (err) {
    console.error("❌ Error in getExpenseRecordsForClaim:", err);
    return { success: false, message: err.message, data: [] };
  }
}

// 🟢 2. รันเลขที่ใบตั้งเบิกถัดไป (เช่น SBCE1169-0001)
async function getNextClaimNo(dateStr) {
  try {
    const target = parseDocPeriod(dateStr, 'SBCE');
    const trackerDoc = await db.collection('claim_no').doc(target.docIdMMYYYY).get();
    let lastNumber = 0;

    if (trackerDoc.exists) {
      lastNumber = Number(trackerDoc.data().last_number || 0);
    } else {
      const snapshot = await db.collection('claim_records')
        .where('claimNo', '>=', target.prefix + '-')
        .where('claimNo', '<=', target.prefix + '-\uf8ff')
        .get();

      snapshot.forEach(doc => {
        const cNo = String(doc.data().claimNo || '');
        const numPart = parseInt(cNo.replace(target.prefix + '-', ''), 10);
        if (!isNaN(numPart) && numPart > lastNumber) lastNumber = numPart;
      });
    }

    const nextNumber = lastNumber + 1;
    const fullClaimNo = `${target.prefix}-${String(nextNumber).padStart(4, '0')}`;
    return {
      success: true,
      claimNo: fullClaimNo,
      prefix: target.prefix,
      number: nextNumber,
      trackerDocId: target.docIdMMYYYY
    };
  } catch (err) {
    console.error("❌ Error in getNextClaimNo:", err);
    return { success: false, message: err.message, claimNo: 'SBCE-0001' };
  }
}

// 🟢 3. ยืนยันตั้งเบิกค่าใช้จ่าย (บันทึก 'claim_records' และอัปเดต 'expense_records')
async function confirmClaim(expenseIds, claimDateStr, claimData) {
  try {
    if (!Array.isArray(expenseIds) || expenseIds.length === 0) {
      return { success: false, message: 'กรุณาเลือกอย่างน้อย 1 รายการ' };
    }

    const targetPeriod = parseDocPeriod(claimDateStr, 'SBCE');
    const nextInfo = await getNextClaimNo(claimDateStr);
    if (!nextInfo || !nextInfo.success) {
      return { success: false, message: 'ไม่สามารถสร้างเลขที่ใบตั้งเบิกได้' };
    }
    const initialLastNumber = nextInfo.number - 1;
    const trackerRef = db.collection('claim_no').doc(targetPeriod.docIdMMYYYY);
    let finalClaimNo = '';

    await db.runTransaction(async (transaction) => {
      const trackerDoc = await transaction.get(trackerRef);
      let currentNum = initialLastNumber;
      if (trackerDoc.exists) {
        currentNum = Number(trackerDoc.data().last_number || 0);
      }

      let candidateNum = currentNum + 1;
      let candidateClaimNo = '';
      let candidateDocId = '';
      let claimRef = null;

      while (true) {
        candidateClaimNo = `${targetPeriod.prefix}-${String(candidateNum).padStart(4, '0')}`;
        candidateDocId = candidateClaimNo.replace(/\//g, "-");
        claimRef = db.collection('claim_records').doc(candidateDocId);

        const existingClaim = await transaction.get(claimRef);
        if (!existingClaim.exists) break;
        candidateNum++;
      }

      const payload = {
        claimNo: candidateClaimNo,
        claimDate: claimDateStr,
        totalAmount: Number(claimData.grandTotal || 0),
        grandTotal: Number(claimData.grandTotal || 0),
        itemCount: expenseIds.length,
        expenseNos: claimData.expenseNos || [],
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      };

      transaction.set(claimRef, payload);
      transaction.set(trackerRef, {
        last_prefix: targetPeriod.prefix,
        last_number: candidateNum,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      }, { merge: true });

      finalClaimNo = candidateClaimNo;
    });

    const batch = db.batch();
    expenseIds.forEach(id => {
      const ref = db.collection('expense_records').doc(String(id));
      batch.update(ref, {
        isRequisition: true,
        claimNo: finalClaimNo,
        requisitionNo: finalClaimNo,
        requisitionAt: firebase.firestore.FieldValue.serverTimestamp()
      });
    });
    await batch.commit();

    return { success: true, claimNo: finalClaimNo, message: 'บันทึกตั้งเบิกสำเร็จ' };
  } catch (err) {
    console.error("❌ Error in confirmClaim:", err);
    return { success: false, message: err.message };
  }
}

// ==================== PAYMENT SYSTEM HELPERS ====================

// 🟢 1. ดึงรายการขายเงินเชื่อรายเดือน (Collection: 'sales_records')
async function getCreditSalesByMonth(yearMonthStr, buyerFilter = 'ALL') {
  try {
    const parts = yearMonthStr.replace(/-/g, '/').split('/');
    const yearAD = parts[0];
    const month = String(parts[1]).padStart(2, '0');
    
    const lastDay = new Date(parseInt(yearAD, 10), parseInt(month, 10), 0).getDate();
    const startDate = `${yearAD}/${month}/01`;
    const endDate = `${yearAD}/${month}/${String(lastDay).padStart(2, '0')}`;

    let query = db.collection('sales_records');
    query = query.where('date', '>=', startDate).where('date', '<=', endDate);

    const snapshot = await query.limit(3000).get();
    const records = [];

    snapshot.forEach(doc => {
      const data = doc.data();
      const pType = String(data.paymentType || '').trim();
      const pStatus = String(data.paymentStatus || '').toLowerCase();

      // กรองเฉพาะรายการที่เป็นเงินเชื่อ หรือสถานะยังไม่ชำระ
      if (pType === 'เงินเชื่อ' || pStatus === 'unpaid') {
        const bName = String(data.buyerName || '').trim();
        if (buyerFilter === 'ALL' || bName === buyerFilter.trim()) {
          records.push({
            docId: doc.id,
            id: doc.id,
            ...data
          });
        }
      }
    });

    records.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    return { success: true, data: records };
  } catch (err) {
    console.error("❌ Error in getCreditSalesByMonth:", err);
    return { success: false, message: err.message, data: [] };
  }
}

// 🟢 2. อัปเดตสถานะชำระเงินของลูกหนี้เงินเชื่อ (Paid)
async function updateSalePaymentStatus(docId, paidDate, saleDate) {
  try {
    if (!docId) return { success: false, message: 'ไม่พบรหัสเอกสาร (docId)' };

    const cleanDocId = String(docId).replace(/\//g, "-").trim();
    const docRef = db.collection('sales_records').doc(cleanDocId);

    const updatePayload = {
      paymentStatus: 'paid',
      paidDate: paidDate || new Date().toISOString().split('T')[0],
      paidAt: firebase.firestore.FieldValue.serverTimestamp(),
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    };

    await docRef.update(updatePayload);

    // 📌 คำนวณสรุปยอดรายเดือนใหม่ (ถ้ามีฟังก์ชันนี้อยู่ในระบบ)
    if (typeof recalculateMonthlySummary === 'function') {
      await recalculateMonthlySummary(saleDate || paidDate);
    }

    return { success: true, message: 'อัปเดตสถานะการชำระเงินเรียบร้อยแล้ว' };
  } catch (err) {
    console.error("❌ Error in updateSalePaymentStatus:", err);
    return { success: false, message: err.message };
  }
}

// 🟢 3. ดึงรายการค่าใช้จ่ายบริษัทรายเดือน (Collection: 'expense_records')
async function getCompanyExpensesByMonth(yearMonthStr) {
  try {
    const parts = yearMonthStr.replace(/-/g, '/').split('/');
    const yearAD = parts[0];
    const month = String(parts[1]).padStart(2, '0');

    const lastDay = new Date(parseInt(yearAD, 10), parseInt(month, 10), 0).getDate();
    const startDate = `${yearAD}/${month}/01`;
    const endDate = `${yearAD}/${month}/${String(lastDay).padStart(2, '0')}`;

    let query = db.collection('expense_records');
    query = query.where('date', '>=', startDate).where('date', '<=', endDate);

    const snapshot = await query.limit(3000).get();
    const records = [];

    snapshot.forEach(doc => {
      const data = doc.data();
      records.push({
        docId: doc.id,
        id: doc.id,
        ...data
      });
    });

    records.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    return { success: true, data: records };
  } catch (err) {
    console.error("❌ Error in getCompanyExpensesByMonth:", err);
    return { success: false, message: err.message, data: [] };
  }
}

// 🟢 4. อัปเดตสถานะการโอนจ่ายค่าใช้จ่ายบริษัท (Transferred)
async function updateExpenseTransferStatus(docId, transferAccount, transferDate, expDate) {
  try {
    if (!docId) return { success: false, message: 'ไม่พบรหัสเอกสาร (docId)' };

    const cleanDocId = String(docId).replace(/\//g, "-").trim();
    const expRef = db.collection('expense_records').doc(cleanDocId);

    // Step 1: อ่านข้อมูลยอดเงินและรายการเดิม
    const expDoc = await expRef.get();
    let amount = 0;
    let remarks = "โอนจ่ายค่าใช้จ่าย";

    if (expDoc.exists) {
      const f = expDoc.data();
      amount = parseFloat(f.totalWithVat || f.amount || 0);
      remarks = f.payeeName || f.itemName || f.category || remarks;
    }

    // Step 2: อัปเดตข้อมูลลง expense_records
    const finalTransferDate = transferDate || new Date().toISOString().split('T')[0];
    const updatePayload = {
      paymentType: 'เงินโอน',
      transferAccount: transferAccount || '',
      transferDate: finalTransferDate,
      transferStatus: 'transferred',
      transferredAt: firebase.firestore.FieldValue.serverTimestamp(),
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    };

    await expRef.update(updatePayload);

    // Step 3: บันทึกข้อมูลลง Collection transfer_records
    try {
      await db.collection('transfer_records').add({
        date: finalTransferDate || expDate,
        fromAccount: transferAccount || '',
        amount: amount,
        remarks: remarks,
        expenseDocId: cleanDocId,
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });
    } catch (tErr) {
      console.warn("⚠️ ไม่สามารถบันทึก transfer_records ได้:", tErr);
    }

    // Step 4: คำนวณสรุปยอดรายเดือนใหม่ (ถ้ามีฟังก์ชันนี้อยู่ในระบบ)
    if (typeof recalculateMonthlySummary === 'function') {
      await recalculateMonthlySummary(expDate || finalTransferDate);
    }

    return { success: true, message: 'บันทึกเรียบร้อย' };
  } catch (err) {
    console.error("❌ Error in updateExpenseTransferStatus:", err);
    return { success: false, message: err.message };
  }
}

// ==================== RECEIPT SYSTEM HELPERS ====================

/**
 * 🟢 1. ดึงรายการขายที่ยังไม่ได้ออกใบเสร็จรับเงิน (isReceiptIssued != true)
 */
async function getUnreceiptedSalesRecords(yearMonthStr, buyerFilter = 'ALL') {
  try {
    const parts = yearMonthStr.replace(/-/g, '/').split('/');
    const yearAD = parts[0];
    const month = String(parts[1]).padStart(2, '0');

    const lastDay = new Date(parseInt(yearAD, 10), parseInt(month, 10), 0).getDate();
    const startDate = `${yearAD}/${month}/01`;
    const endDate = `${yearAD}/${month}/${String(lastDay).padStart(2, '0')}`;

    let query = db.collection('sales_records');
    query = query.where('date', '>=', startDate).where('date', '<=', endDate);

    const snapshot = await query.limit(3000).get();
    const records = [];

    snapshot.forEach(doc => {
      const f = doc.data();
      const isReceiptIssued = f.isReceiptIssued === true;

      // ข้ามรายการที่ออกใบเสร็จไปแล้ว
      if (isReceiptIssued) return;

      const buyerName = String(f.buyerName || '').trim();

      // กรองชื่อผู้ซื้อ (ถ้าระบุ)
      if (buyerFilter && buyerFilter !== 'ALL' && buyerName !== buyerFilter.trim()) return;

      const pricePerLiter = parseFloat(f.pricePerLiter || f.unitPrice || 0);
      const liters = parseFloat(f.liters || f.qty || 0);
      const qty = parseFloat(f.qty || liters || 0);
      const unitPrice = parseFloat(f.unitPrice || pricePerLiter || 0);
      const totalAmount = parseFloat(f.totalAmount || 0);

      records.push({
        id: doc.id,
        docId: doc.id,
        saleNo: f.saleNo || doc.id,
        receiptNo: f.receiptNo || '-',
        date: f.date || '-',
        buyerName: buyerName || '-',
        itemType: f.itemType || 'น้ำมัน',
        itemName: f.itemName || f.itemType || 'น้ำมัน',
        pricePerLiter: pricePerLiter,
        unitPrice: unitPrice,
        liters: liters,
        qty: qty,
        totalAmount: totalAmount,
        remarks: f.remarks || ''
      });
    });

    // เรียงลำดับ: วันที่น้อยไปมาก ➔ เลขที่บิลน้อยไปมาก
    records.sort((a, b) => {
      if (a.date !== b.date) {
        return (a.date || '').localeCompare(b.date || '');
      }
      return (a.saleNo || '').localeCompare(b.saleNo || '', undefined, { numeric: true, sensitivity: 'base' });
    });

    return { success: true, data: records };
  } catch (err) {
    console.error("❌ Error in getUnreceiptedSalesRecords:", err);
    return { success: false, message: err.message, data: [] };
  }
}

/**
 * 🟢 2. ดึงข้อมูลผู้ซื้อทั้งหมด (buyer collection) สำหรับทำ Mapping
 */
async function getBuyerMapFromFirestore() {
  try {
    const snapshot = await db.collection('buyer').get();
    const buyerMap = {};

    snapshot.forEach(doc => {
      const f = doc.data();
      const name = (f.name || '').trim();
      if (name) {
        buyerMap[name] = {
          name: (f.fullname || name).trim(),
          addr: (f.address || '').trim(),
          tax: (f.taxid || '').trim()
        };
      }
    });

    return buyerMap;
  } catch (err) {
    console.error("❌ Error fetching buyer collection:", err);
    return {};
  }
}

/**
 * 🟢 3. เรียก API / Web App สร้างไฟล์ PDF ใบเสร็จรับเงินจาก Google Slides Template
 */
async function createBatchReceiptsFromFirestore(selectedSaleIds) {
  try {
    if (!selectedSaleIds || !Array.isArray(selectedSaleIds) || selectedSaleIds.length === 0) {
      return { success: false, message: "กรุณาเลือกรายการที่ต้องการออกใบเสร็จ" };
    }

    // กรณีเชื่อมต่อผ่าน Endpoint / Function บันทึกออกใบเสร็จ
    if (typeof callBackendApi === 'function') {
      return await callBackendApi('createBatchReceiptsFromFirestore', { selectedSaleIds });
    }

    // กรณีอัปเดตสถานะใน Firestore Client Direct (สำรอง)
    const batch = db.batch();
    const todayStr = new Date().toISOString().split('T')[0].replace(/-/g, '/');

    selectedSaleIds.forEach(docId => {
      const docRef = db.collection('sales_records').doc(docId);
      batch.update(docRef, {
        isReceiptIssued: true,
        receiptDate: todayStr,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      });
    });

    await batch.commit();

    return {
      success: true,
      count: selectedSaleIds.length,
      message: "อัปเดตสถานะออกใบเสร็จเรียบร้อยแล้ว"
    };
  } catch (err) {
    console.error("❌ Error in createBatchReceiptsFromFirestore:", err);
    return { success: false, message: err.message };
  }
}

async function updateSalesReceiptStatusInFirestore(selectedSaleIds) {
  try {
    const batch = db.batch();
    const todayStr = new Date().toISOString().split('T')[0].replace(/-/g, '/');

    selectedSaleIds.forEach(docId => {
      const docRef = db.collection('sales_records').doc(docId);
      batch.update(docRef, {
        isReceiptIssued: true,
        receiptDate: todayStr,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      });
    });

    await batch.commit();
    return { success: true };
  } catch (err) {
    console.error("❌ Error in updateSalesReceiptStatusInFirestore:", err);
    return { success: false, message: err.message };
  }
}

// public/js/firestore.js

// 🟢 1. วาง URL ไว้ด้านบนสุดของไฟล์ firestore.js
const GAS_WEB_APP_URL = "https://script.google.com/macros/s/AKfycbzEuhTvEqFMUa6yNXkEFm7NC8UeJhUVXAu9cvavdWJZltiJTcG7S2AgWrBkEVJz90pxSQ/exec";

// 🟢 2. ฟังก์ชันกลางสำหรับส่ง Request ไปยัง GAS Web App
async function callBackendApi(actionName, payload = {}) {
  try {
    const response = await fetch(GAS_WEB_APP_URL, {
      method: "POST",
      headers: {
        "Content-Type": "text/plain;charset=utf-8"
      },
      body: JSON.stringify({
        action: actionName,
        ...payload
      })
    });

    return await response.json();
  } catch (err) {
    console.error("❌ callBackendApi Error:", err);
    return { success: false, message: err.message };
  }
}

// ==================== FINANCIAL SUMMARY MODULE ====================

/**
 * 🟢 บันทึกตั้งค่าเงินทุนลง Firestore Document: settings/capital
 */
async function saveCapitalSettingsData(compCap, paCap, borrowedCap) {
  try {
    await db.collection('settings').doc('capital').set({
      companyCapital: parseFloat(compCap) || 0,
      paCapital: parseFloat(paCap) || 0,
      borrowedCapital: parseFloat(borrowedCap) || 0,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });

    return { success: true, message: 'บันทึกตั้งค่าส่วนของทุนเรียบร้อยแล้ว' };
  } catch (err) {
    console.error("❌ Error saveCapitalSettingsData:", err);
    return { success: false, message: err.message };
  }
}

/**
 * 🟢 คำนวณสรุปข้อมูลการเงินรายเดือน (รอบ 12 เดือน เริ่มจาก ต.ค. ของปีที่เลือก)
 */
async function getFinancialSummaryData(selectedYearStr) {
  try {
    let startYearAD = parseInt(selectedYearStr, 10) || new Date().getFullYear();
    if (startYearAD > 2400) startYearAD -= 543; // แปลง พ.ศ. เป็น ค.ศ.
    
    // 1. ดึงข้อมูลส่วนของทุนจาก settings/capital
    let companyCapital = 0, paCapital = 0, borrowedCapital = 0;
    try {
      const capitalDoc = await db.collection('settings').doc('capital').get();
      if (capitalDoc.exists) {
        const capData = capitalDoc.data();
        companyCapital = parseFloat(capData.companyCapital || 0);
        paCapital = parseFloat(capData.paCapital || 0);
        borrowedCapital = parseFloat(capData.borrowedCapital || 0);
      }
    } catch (e) {
      console.warn("⚠️ ไม่พบเอกสาร settings/capital", e);
    }
    const totalCapital = companyCapital + paCapital;

    // 2. กำหนดช่วง 12 เดือน (เริ่ม ต.ค. ปีที่เลือก -> ก.ย. ปีถัดไป)
    const months = [
      { m: 10, y: startYearAD, name: 'ตุลาคม' },
      { m: 11, y: startYearAD, name: 'พฤศจิกายน' },
      { m: 12, y: startYearAD, name: 'ธันวาคม' },
      { m: 1, y: startYearAD + 1, name: 'มกราคม' },
      { m: 2, y: startYearAD + 1, name: 'กุมภาพันธ์' },
      { m: 3, y: startYearAD + 1, name: 'มีนาคม' },
      { m: 4, y: startYearAD + 1, name: 'เมษายน' },
      { m: 5, y: startYearAD + 1, name: 'พฤษภาคม' },
      { m: 6, y: startYearAD + 1, name: 'มิถุนายน' },
      { m: 7, y: startYearAD + 1, name: 'กรกฎาคม' },
      { m: 8, y: startYearAD + 1, name: 'สิงหาคม' },
      { m: 9, y: startYearAD + 1, name: 'กันยายน' }
    ];

    const startDateStr = `${startYearAD}/10/01`;
    const endDateStr = `${startYearAD + 1}/09/30`;

    // โครงสร้างสะสมรายเดือน
    const monthlyMap = {};
    months.forEach(item => {
      const key = `${item.y}-${String(item.m).padStart(2, '0')}`;
      monthlyMap[key] = {
        monthKey: key,
        monthName: item.name,
        yearBE: item.y + 543,
        sales: 0,
        cashSales: 0,
        expenses: 0,
        cost: 0,
        otherExp: 0,
        liters95: 0,
        litersDiesel: 0,
        netProfit: 0,
        ar: 0
      };
    });

    // 3. ดึงรายการขาย (sales_records)
    const salesSnap = await db.collection('sales_records')
      .where('date', '>=', startDateStr)
      .where('date', '<=', endDateStr)
      .get();

    let totalSales = 0, cashSales = 0, totalAR = 0;

    salesSnap.forEach(doc => {
      const f = doc.data();
      const amount = parseFloat(f.totalAmount || f.amount || 0);
      const rawDate = String(f.date || '').replace(/-/g, '/');
      const parts = rawDate.split('/');
      
      if (parts.length === 3) {
        let y = parseInt(parts[0], 10);
        if (y > 2400) y -= 543;
        const key = `${y}-${parts[1].padStart(2, '0')}`;

        if (monthlyMap[key]) {
          monthlyMap[key].sales += amount;

          const checkItem = `${f.itemName || ''} ${f.itemType || ''}`;
          const litersVal = parseFloat(f.liters || f.qty || 0);
          if (checkItem.includes('ดีเซล')) {
            monthlyMap[key].litersDiesel += litersVal;
          } else {
            monthlyMap[key].liters95 += litersVal;
          }

          const pType = String(f.paymentType || '').trim();
          const pStatus = String(f.paymentStatus || 'unpaid').trim();

          if (pType === 'เงินสด' || pType === 'cash') {
            monthlyMap[key].cashSales += amount;
            cashSales += amount;
          }

          if ((pType === 'เงินเชื่อ' || pType === 'credit') && pStatus !== 'paid') {
            monthlyMap[key].ar += amount;
            totalAR += amount;
          }
        }
      }
      totalSales += amount;
    });

    // 4. ดึงรายการค่าใช้จ่าย (เช็คคอลเลกชัน expense_records หรือ expenses)
    let totalExpenses = 0, costExpenses = 0, otherExpenses = 0;
    
    let expSnap;
    try {
      expSnap = await db.collection('expense_records')
        .where('date', '>=', startDateStr)
        .where('date', '<=', endDateStr)
        .get();
      
      if (expSnap.empty) {
        expSnap = await db.collection('expenses')
          .where('date', '>=', startDateStr)
          .where('date', '<=', endDateStr)
          .get();
      }
    } catch (e) {
      console.warn("⚠️ ดึงค่าใช้จ่ายทั้งหมดแบบ Fallback", e);
      expSnap = await db.collection('expense_records').get();
    }

    expSnap.forEach(doc => {
      const ef = doc.data();
      // ดึงยอดเงินจากทุกฟิลด์ที่เป็นไปได้
      const amt = parseFloat(ef.totalWithVat || ef.totalAmount || ef.amount || ef.total || 0);
      const category = String(ef.category || '').trim();
      const itemName = String(ef.itemName || '').trim();
      
      const isCost = (category.includes("ซื้อน้ำมัน") || category.includes("น้ำมัน") || itemName.includes("95") || itemName.includes("ดีเซล"));
      const rawDate = String(ef.date || ef.transferDate || '').replace(/-/g, '/');
      const parts = rawDate.split('/');
      
      if (parts.length === 3) {
        let y = parseInt(parts[0], 10);
        if (y > 2400) y -= 543;
        const key = `${y}-${parts[1].padStart(2, '0')}`;
        
        if (monthlyMap[key]) {
          // 🟢 บวกสะสมค่าใช้จ่ายทุกรายการ ไม่ติดเงื่อนไขข้ามรายการ
          monthlyMap[key].expenses += amt;
          if (isCost) {
            monthlyMap[key].cost += amt;
          } else {
            monthlyMap[key].otherExp += amt;
          }
        }
      }

      totalExpenses += amt;
      if (isCost) costExpenses += amt;
      else otherExpenses += amt;
    });

    // 5. ดึงรายการโอนจ่าย (transfer_records หรือ collection_transfers)
    const transferList = [];
    let transferTotal = 0;
    try {
      let transferSnap = await db.collection('transfer_records').get();
      if (transferSnap.empty) {
        transferSnap = await db.collection('collection_transfers').get();
      }

      transferSnap.forEach(doc => {
        const tf = doc.data();
        const amt = parseFloat(tf.amount || tf.totalAmount || 0);
        transferTotal += amt;
        transferList.push({
          date: tf.date || tf.transferDate || '-',
          account: tf.fromAccount || tf.account || tf.channel || '-',
          amount: amt,
          remarks: tf.remarks || tf.details || '-'
        });
      });
    } catch (e) {
      console.warn("⚠️ ไม่พบคอลเลกชันรายการโอนจ่าย", e);
    }

    transferList.sort((a, b) => new Date(b.date) - new Date(a.date));

    const netProfit = totalSales - totalExpenses;
    const monthlyList = Object.values(monthlyMap);

    return {
      success: true,
      summary: {
        totalSales,
        totalExpenses,
        costExpenses,
        otherExpenses,
        netProfit,
        borrowedCapital,
        totalAR,
        companyCapital,
        paCapital,
        totalCapital,
        cashSales,
        transferTotal
      },
      transferList,
      monthlyList
    };

  } catch (err) {
    console.error("❌ Error in getFinancialSummaryData:", err);
    return { success: false, message: err.message };
  }
}

async function updateSalePaymentStatusInFirestore(docId, paidDate, saleDate) {
  try {
    const todayStr = paidDate || new Date().toISOString().split('T')[0];
    await db.collection('sales_records').doc(docId).update({
      paymentStatus: 'paid',
      paidDate: todayStr,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    });

    // recalculate monthly summary
    if (typeof recalculateMonthlySummaryInFirestore === 'function') {
      await recalculateMonthlySummaryInFirestore(saleDate || todayStr);
    }

    return { success: true, message: 'อัปเดตการชำระเงินเรียบร้อยแล้ว' };
  } catch (err) {
    console.error("❌ Error in updateSalePaymentStatusInFirestore:", err);
    return { success: false, message: err.message };
  }
}

async function updateExpenseTransferStatusInFirestore(docId, transferAccount, transferDate, expDate, amount, remarks) {
  try {
    const tfDate = transferDate || new Date().toISOString().split('T')[0];

    // 1. อัปเดตเอกสาร expense_records
    await db.collection('expense_records').doc(docId).update({
      paymentType: 'เงินโอน',
      transferStatus: 'transferred',
      transferAccount: transferAccount,
      transferDate: tfDate,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    });

    // 2. บันทึกประวัติลง transfer_records (เพื่อให้ขึ้นในตารางโอนจ่าย)
    await db.collection('transfer_records').add({
      date: tfDate,
      fromAccount: transferAccount || '-',
      amount: parseFloat(amount) || 0,
      remarks: remarks || 'โอนจ่ายค่าใช้จ่าย',
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });

    // 3. คำนวณสรุปรายเดือนใหม่
    if (typeof recalculateMonthlySummaryInFirestore === 'function') {
      await recalculateMonthlySummaryInFirestore(expDate || tfDate);
    }

    return { success: true, message: 'บันทึกการโอนจ่ายสำเร็จ' };
  } catch (err) {
    console.error("❌ Error in updateExpenseTransferStatusInFirestore:", err);
    return { success: false, message: err.message };
  }
}

function parseMonthKey(dateStr) {
  const std = toStandardYYYYMMDD(dateStr);
  if (!std) return null;
  const parts = std.split('/');
  if (parts.length < 2) return null;
  return `${parts[0]}-${parts[1]}`; // คืนค่า YYYY-MM
}

async function recalculateMonthlySummaryInFirestore(dateStr) {
  try {
    const ym = parseMonthKey(dateStr);
    if (!ym) return;

    const parts = ym.split("-");
    const year = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10);
    const lastDay = new Date(year, month, 0).getDate();
    
    const startFormatted = `${year}/${String(month).padStart(2, '0')}/01`;
    const endFormatted = `${year}/${String(month).padStart(2, '0')}/${String(lastDay).padStart(2, '0')}`;

    // 1. ดึง sales_records ของเดือน
    const salesSnap = await db.collection('sales_records')
      .where('date', '>=', startFormatted)
      .where('date', '<=', endFormatted)
      .get();

    let sales = 0, cashSales = 0, liters = 0, liters95 = 0, litersDiesel = 0, ar = 0;

    salesSnap.forEach(doc => {
      const f = doc.data();
      const amt = parseFloat(f.totalAmount || 0);
      const l = parseFloat(f.liters || f.qty || 0);
      const itemName = String(f.itemName || '').trim();
      const itemType = String(f.itemType || '').trim();
      const pStatus = String(f.paymentStatus || 'unpaid').trim();
      const pType = String(f.paymentType || '').trim();

      const isDiesel = itemName.includes("ดีเซล") || itemType.includes("ดีเซล");
      const isCash = (pType === 'เงินสด' || pType === 'cash');

      sales += amt;
      if (isCash) cashSales += amt;
      liters += l;
      if (isDiesel) litersDiesel += l;
      else liters95 += l;

      // คิดเป็นลูกหนี้เฉพาะรายการเงินเชื่อที่ยังไม่ออกใบเสร็จหรือยังไม่จ่าย (unpaid)
      if ((pType === 'เงินเชื่อ' || pType === 'credit') && pStatus !== 'paid') {
        ar += amt;
      }
    });

    // 2. ดึง expense_records ของเดือน
    let expenses = 0, cost = 0, otherExp = 0, transferTotal = 0;
    try {
      const expSnap = await db.collection('expense_records')
        .where('date', '>=', startFormatted)
        .where('date', '<=', endFormatted)
        .get();

      expSnap.forEach(doc => {
        const f = doc.data();
        const amt = parseFloat(f.totalWithVat || f.amount || 0);
        const category = String(f.category || '').trim();
        const itemName = String(f.itemName || '').trim();
        const pType = String(f.paymentType || '').trim();
        const tStatus = String(f.transferStatus || '').trim();

        expenses += amt;
        const isCost = (category.includes("ซื้อน้ำมัน") || itemName.includes("95") || itemName.includes("ดีเซล"));
        if (isCost) cost += amt;
        else otherExp += amt;

        if (pType === 'เงินโอน' || tStatus === 'transferred') {
          transferTotal += amt;
        }
      });
    } catch (e) {
      console.warn("⚠️ ไม่พบ expense_records ในช่วงเวลานี้");
    }

    // 3. บันทึกผลรวมลง monthly_summary/YYYY-MM
    await db.collection('monthly_summary').doc(ym).set({
      monthKey: ym,
      totalSales: sales,
      cashSales: cashSales,
      totalExpenses: expenses,
      costExpenses: cost,
      otherExpenses: otherExp,
      totalLiters: liters,
      liters95: liters95,
      litersDiesel: litersDiesel,
      accountsReceivable: ar,
      transferTotal: transferTotal,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });

    console.log(`✅ คำนวณยอดสรุปประจำเดือน ${ym} สำเร็จ`);
  } catch (err) {
    console.error("❌ Error in recalculateMonthlySummaryInFirestore:", err);
  }
}

/**
 * 🟢 ดึงข้อมูลรายงานยอดขายตามลูกค้า (สรุปยอดขาย 95 และ ดีเซล รายบุคคล)
 * ดึงข้อมูลตรงจาก Firestore Direct
 */
async function getCustomerSalesReportFromFirestore() {
  try {
    const buyerMap = {};

    // 1. ดึงข้อมูลผู้ซื้อทั้งหมดจากคอลเลกชัน 'buyer'
    const buyerSnap = await db.collection('buyer').get();
    
    buyerSnap.forEach(doc => {
      const f = doc.data();
      const docId = doc.id;
      const name = (f.name || docId || '').trim();
      
      if (name) {
        // อ่าน salesSummary ที่บันทึกสะสมไว้ในเอกสาร buyer (เหมือน GAS เดิม)
        const summary = f.salesSummary || {};
        const s95 = summary['95'] || summary['gasohol95'] || { totalLiters: 0, totalAmount: 0 };
        const sDiesel = summary['diesel'] || { totalLiters: 0, totalAmount: 0 };

        buyerMap[name] = {
          id: docId,
          name: name,
          fullname: (f.fullname || name).trim(),
          address: f.address || '-',
          taxid: f.taxid || '-',
          salesSummary: {
            '95': {
              totalLiters: parseFloat(s95.totalLiters || s95.liters || 0),
              totalAmount: parseFloat(s95.totalAmount || s95.amount || 0)
            },
            'diesel': {
              totalLiters: parseFloat(sDiesel.totalLiters || sDiesel.liters || 0),
              totalAmount: parseFloat(sDiesel.totalAmount || sDiesel.amount || 0)
            }
          }
        };
      }
    });

    // 2. สำรองข้อมูล: สแกน sales_records เพิ่มเติมกรณีลูกค้ายังไม่มี salesSummary
    const salesSnap = await db.collection('sales_records').get();

    salesSnap.forEach(doc => {
      const f = doc.data();
      const buyerName = String(f.buyerName || '').trim();
      if (!buyerName) return;

      // ถ้าไม่เคยมีข้อมูลลูกค้าคนนี้ใน buyerMap ให้สร้างใหม่
      if (!buyerMap[buyerName]) {
        buyerMap[buyerName] = {
          id: buyerName,
          name: buyerName,
          fullname: buyerName,
          address: '-',
          taxid: '-',
          salesSummary: {
            '95': { totalLiters: 0, totalAmount: 0 },
            'diesel': { totalLiters: 0, totalAmount: 0 }
          }
        };
      }

      const bObj = buyerMap[buyerName];
      const s95L = bObj.salesSummary['95'].totalLiters;
      const sDieselL = bObj.salesSummary['diesel'].totalLiters;

      // ถ้าใน buyer document ยังไม่มีการลงบันทึกยอดสะสม (ยังเป็น 0) ให้ใช้ยอดจาก sales_records สมทบ
      if (s95L === 0 && sDieselL === 0) {
        const amt = parseFloat(f.totalAmount || f.amount || 0);
        const liters = parseFloat(f.liters || f.qty || 0);
        const checkText = `${f.itemName || ''} ${f.itemType || ''}`;
        const isDiesel = checkText.includes('ดีเซล');

        if (isDiesel) {
          bObj.salesSummary['diesel'].totalLiters += liters;
          bObj.salesSummary['diesel'].totalAmount += amt;
        } else {
          bObj.salesSummary['95'].totalLiters += liters;
          bObj.salesSummary['95'].totalAmount += amt;
        }
      }
    });

    const dataList = Object.values(buyerMap);
    return { success: true, data: dataList };

  } catch (err) {
    console.error("❌ Error in getCustomerSalesReportFromFirestore:", err);
    return { success: false, message: err.message };
  }
}

async function getExpenseRecordsByDateRangeFromFirestore(startDateStr, endDateStr) {
  try {
    // ดึงเอกสารทั้งหมดจาก expense_records แล้วมากรองวันที่บน Client-side เพื่อรองรับทั้งฟอร์แมต YYYY-MM-DD และ YYYY/MM/DD
    const snapshot = await db.collection('expense_records').get();

    const records = [];
    snapshot.forEach(doc => {
      const f = doc.data();
      const rawDate = String(f.date || f.transferDate || '').replace(/\//g, '-');
      
      // กรองเฉพาะรายการที่อยู่ในช่วงวันที่ที่เลือก
      if (!startDateStr || !endDateStr || (rawDate >= startDateStr && rawDate <= endDateStr)) {
        records.push({
          id: doc.id,
          date: rawDate || '-',
          category: (f.category || 'อื่นๆ').trim(),
          itemName: f.itemName || f.payeeName || '-',
          liters: parseFloat(f.liters || f.qty || 0),
          amount: parseFloat(f.totalWithVat || f.totalAmount || f.amount || f.total || 0),
          transferAccount: f.transferAccount || f.fromAccount || f.account || '-',
          transferDate: String(f.transferDate || '-').replace(/\//g, '-'),
          remarks: f.remarks || f.details || '-'
        });
      }
    });

    // เรียงลำดับจากวันที่ล่าสุด
    records.sort((a, b) => (b.date > a.date ? 1 : -1));

    return { success: true, data: records };
  } catch (err) {
    console.error("❌ Error in getExpenseRecordsByDateRangeFromFirestore:", err);
    return { success: false, message: err.message };
  }
}

// ==================== ACTIVITY AUDIT LOG SYSTEM ====================
function getCurrentActor() {
  try {
    if (window.currentUser && (window.currentUser.username || window.currentUser.name)) {
      return {
        username: window.currentUser.username || window.currentUser.name,
        name: window.currentUser.name || window.currentUser.username,
        role: window.currentUser.role || 'staff'
      };
    }
    // ✅ ดึงจาก 'sbTropicalUser' ที่ login.js บันทึกไว้เป็นอันดับแรก
    const raw = sessionStorage.getItem('sbTropicalUser') || localStorage.getItem('user') || sessionStorage.getItem('user') || localStorage.getItem('currentUser');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && (parsed.username || parsed.name)) {
        return {
          username: parsed.username || parsed.name,
          name: parsed.name || parsed.username,
          role: parsed.role || 'staff'
        };
      }
    }
  } catch (e) {}
  return { username: 'unknown', name: 'ไม่ระบุผู้ใช้งาน', role: 'unknown' };
}

async function writeActivityLog({
  module = 'GENERAL',
  functionName = '',
  action = '',
  docId = '',
  refNo = '',
  summary = '',
  beforeData = null,
  afterData = null
}) {
  try {
    const actor = getCurrentActor();
    const now = new Date();

    // สร้างรูปแบบ yyyymmdd-HHmmss (ค.ศ.) สำหรับใช้เป็นชื่อ Document ID
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const hh = String(now.getHours()).padStart(2, '0');
    const min = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    const randSuffix = Math.random().toString(36).substring(2, 5); // กันซ้ำกรณีเกิดพร้อมกันใน 1 วินาที

    const customLogDocId = `${yyyy}${mm}${dd}-${hh}${min}${ss}-${randSuffix}`;

    const dateStr = now.toLocaleString('th-TH', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });

    await db.collection('activity_logs').doc(customLogDocId).set({
      timestamp: firebase.firestore.FieldValue.serverTimestamp(),
      dateStr: dateStr,
      module: module,
      functionName: functionName,
      action: action,
      docId: String(docId || ''),
      refNo: String(refNo || ''),
      actorUsername: actor.username,
      actorName: actor.name,
      actorRole: actor.role,
      summary: summary,
      beforeData: beforeData || null,
      afterData: afterData || null,
      device: /Mobile|Android|iPhone/i.test(navigator.userAgent) ? 'Mobile' : 'Desktop'
    });
  } catch (err) {
    console.warn('⚠️ writeActivityLog failed:', err);
  }
}