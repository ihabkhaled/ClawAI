import type { SpeechCostsLocaleTranslation } from '@/types/speech-cost-i18n.types';

export const speechCostsTh: SpeechCostsLocaleTranslation = {
  nav: { adminSpeechCosts: 'ค่าใช้จ่ายด้านเสียง' },
  title: 'ค่าใช้จ่ายการแปลงเสียงเป็นข้อความ',
  description:
    'ค่าแปลงเสียงเป็นข้อความที่แพลตฟอร์มจ่ายเองโดยไม่ได้เรียกเก็บจากผู้ใช้ เสียงของ Live Intelligence และ Highlight Studio นับอยู่ในหน้าผู้ดูแลของแต่ละส่วน ยกเว้นกรณีที่คำตอบส่งไปไม่ถึง',
  periodLabel: 'ช่วงเวลา',
  periodDays: '{days} วันล่าสุด',
  periodNote: 'นับวันตามเวลา UTC',
  loading: 'กำลังโหลดค่าใช้จ่าย…',
  error: 'โหลดค่าใช้จ่ายไม่สำเร็จ',
  empty: 'ไม่มีค่าแปลงเสียงเป็นข้อความของแพลตฟอร์มในช่วงเวลานี้',
  help: 'รายการที่ถูกตัด ถูกบล็อก คำตอบส่งไม่ถึง และความล้มเหลวอื่น รวมกันเท่ากับการเรียกทั้งหมด การเรียกแบบประมาณคือการเรียกที่ไม่ได้รับคำตอบ ค่าใช้จ่ายคือจำนวนสูงสุดที่เป็นไปได้ และนับรวมในคอลัมน์ใดคอลัมน์หนึ่งข้างต้นด้วย',
  totals: {
    cost: 'ค่าใช้จ่ายแพลตฟอร์ม',
    calls: 'การเรียก',
    failed: 'ล้มเหลวอื่น ๆ',
    cutOff: 'ถูกตัดกลางคัน',
    blocked: 'ถูกบล็อก',
    undelivered: 'คำตอบส่งไม่ถึง',
    estimated: 'ประมาณการ',
    estimatedCost: 'ในยอดรวมมี {cost} เป็นค่าประมาณ',
    unknownCalls: 'การเรียกที่ไม่ทราบค่าใช้จ่าย: {count}',
  },
  tables: {
    byDay: 'ตามวัน',
    bySource: 'ตามแหล่งที่มา',
    byProvider: 'ตามผู้ให้บริการ',
    byModel: 'ตามโมเดล',
    day: 'วัน',
    source: 'แหล่งที่มา',
    provider: 'ผู้ให้บริการ',
    model: 'ผู้ให้บริการและโมเดล',
  },
  sources: {
    TRANSCRIPTION: 'ไฟล์อัปโหลดและเสียงจากวิดีโอ',
    TRANSCRIPTION_READ: 'การอ่านสื่อ',
    LIVE_INTELLIGENCE: 'การวิเคราะห์สด Live Intelligence',
    HIGHLIGHT_STUDIO: 'คลิปจาก Highlight Studio',
    RESEARCH_MEDIA: 'ไฟล์บันทึกจากการค้นคว้า',
  },
};
