import type { HighlightPlansLocaleTranslation } from '@/types/highlight-plans-i18n.types';
import { fillPluralForms } from '@/utilities/plural-forms.utility';

export const highlightPlansTh: HighlightPlansLocaleTranslation = {
  jobsPerMonth: fillPluralForms({
    other: 'งานไฮไลต์ {count} งานต่อเดือน',
  }),
  unlimitedJobsPerMonth: 'งานไฮไลต์ไม่จำกัดต่อเดือน',
  pricingLine: '{jobs} วิดีโอยาวสูงสุด {duration}',
  marketing: {
    title: 'ขีดจำกัดของ Highlight Studio ในทุกแพ็กเกจ',
    intro:
      'สิ่งที่แต่ละแพ็กเกจทำได้ใน Highlight Studio ตัวเลขเหล่านี้อ่านสดจากการตั้งค่าปัจจุบันของ ClawAI จึงเป็นตัวเลขที่ใช้จริงในวันนี้เสมอ',
    note: 'ตัวเลขแต่ละตัวเป็นเพดาน ไม่ใช่คำสัญญา วิดีโออาจมีช่วงเด่นน้อยกว่าขีดจำกัดจำนวนคลิป ราคาไม่ได้แสดงไว้ที่นี่ คุณจะเห็นราคาประมาณก่อนเริ่มทุกงาน',
    pricingCta: 'ดูแพ็กเกจและราคา',
    jobsPerMonth: 'งานต่อเดือน',
    jobsPerDay: 'งานต่อวัน',
    longestVideo: 'วิดีโอที่ยาวที่สุด',
    clipsPerJob: 'คลิปต่องาน',
    outputQuality: 'คุณภาพคลิปสูงสุด',
    unlimited: 'ไม่จำกัด',
  },
  app: {
    title: 'ขีดจำกัดไฮไลต์ของคุณ',
    jobsUsed: fillPluralForms({
      other: 'เดือนนี้ใช้งานไฮไลต์ไปแล้ว {used} จาก {count} งาน',
    }),
    jobsUsedUnlimited: fillPluralForms({
      other: 'เดือนนี้ใช้งานไฮไลต์ไปแล้ว {count} งาน และไม่จำกัดรายเดือน',
    }),
    longestVideo: 'วิดีโอที่ยาวที่สุด: {duration}',
    clipsPerJob: fillPluralForms({
      other: 'สูงสุด {count} คลิปต่องาน',
    }),
    jobsPerDay: fillPluralForms({
      other: 'สูงสุด {count} งานต่อวัน',
    }),
    comparedToggle: 'เปรียบเทียบแพ็กเกจ',
    comparedIntro: 'ขีดจำกัดไฮไลต์ของทุกแพ็กเกจ แพ็กเกจของคุณมีเครื่องหมายกำกับ',
    comparedCaption: 'ขีดจำกัดไฮไลต์ตามแพ็กเกจ',
    columnPlan: 'แพ็กเกจ',
    columnJobs: 'งานต่อเดือน',
    columnVideo: 'วิดีโอที่ยาวที่สุด',
    columnClips: 'คลิปต่องาน',
    unlimited: 'ไม่จำกัด',
    yourPlan: 'แพ็กเกจของคุณ',
    loading: 'กำลังโหลดแพ็กเกจ…',
    error: 'ตอนนี้โหลดการเปรียบเทียบแพ็กเกจไม่ได้',
    planLink: 'ดูแพ็กเกจของคุณและตัวเลือกการอัปเกรด',
  },
};
