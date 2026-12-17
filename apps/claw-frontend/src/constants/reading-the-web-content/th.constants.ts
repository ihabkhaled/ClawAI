import type { PublicPageSeoCopy } from '@/types/content-registry.types';
import type { ReadingTheWebDictionary } from '@/types/deep-research-marketing-content.types';

/** Public "How we read the web" page copy (th). Shape and rules: `ReadingTheWebDictionary`. */
export const TH_READING_THE_WEB_CONTENT: ReadingTheWebDictionary = {
  eyebrow: 'ตัวอ่านของเรา',
  title: 'เราอ่านเว็บอย่างไร',
  intro:
    'เมื่อ ClawAI ค้นคว้าคำถาม มันจะอ่านหน้าเว็บสาธารณะแทนคุณ หน้านี้อธิบายว่าตัวอ่านของเราทำงานอย่างไร และเจ้าของเว็บไซต์หรือผู้ที่ถูกกล่าวถึงในหน้าใด ๆ ขอให้เราหยุดได้อย่างไร',
  sectionNavLabel: 'ในหน้านี้',
  sections: [
    {
      title: 'เราคือใคร',
      body: 'ตัวอ่านของเราชื่อ ClawAI-ResearchBot คำขอทั่วไปของมันมีชื่อนี้ คุณจึงเห็นได้ในล็อกเซิร์ฟเวอร์ กฎที่คุณเขียนไว้สำหรับ ClawAI-ResearchBot ในไฟล์ robots.txt ใช้กับมัน บางหน้าถูกเปิดด้วยเบราว์เซอร์ทั่วไป และการเข้าชมเหล่านั้นไม่มีชื่อนี้ แต่การตรวจ robots.txt จะเกิดขึ้นก่อนเสมอในทั้งสองกรณี',
    },
    {
      title: 'robots.txt',
      body: 'ก่อนเปิดหน้าใด ตัวอ่านของเราจะอ่าน robots.txt ของเว็บไซต์ และไม่เปิดสิ่งที่ไฟล์ห้ามไว้ มันเว้นระยะระหว่างคำขอ ข้อยกเว้นเดียว: เมื่อมีคนให้ลิงก์เดียวกับ ClawAI และขอให้อ่านหน้านั้น มันจะอ่านเฉพาะหน้านั้น',
    },
    {
      title: 'อ่านอะไร',
      body: 'เฉพาะหน้าสาธารณะ ไม่ล็อกอิน ไม่ใช้บัญชีของใคร และไม่พยายามเลี่ยงการล็อกอินหรือระบบจ่ายเงินก่อนอ่าน',
    },
    {
      title: 'ขอให้เราหยุดหรือลบบางอย่าง',
      body: 'หากไม่ต้องการให้เราอ่านเว็บไซต์ของคุณ ให้เพิ่มกฎสำหรับ ClawAI-ResearchBot ใน robots.txt หากต้องการให้เราลบหน้าหรือโพสต์ของคุณออกจากผลการวิจัยที่เก็บไว้ ให้เขียนถึงเราพร้อมที่อยู่ของหน้านั้น และถ้าทำได้ ระบุเว็บไซต์หรือบุคคลเจ้าของ เราจะตรวจสอบและดำเนินการ',
    },
  ],
  contactLabel: 'เขียนถึง',
  featuresCta: 'ดูว่า ClawAI ทำอะไรได้',
};

export const TH_READING_THE_WEB_SEO: PublicPageSeoCopy = {
  title: 'ClawAI อ่านเว็บอย่างไร: ชื่อตัวอ่านของเรา robots.txt และวิธีขอให้เราหยุด',
  description:
    'ชื่อตัวอ่านเพื่อการวิจัยของ ClawAI วิธีที่มันปฏิบัติตาม robots.txt สิ่งที่มันอ่าน และวิธีที่เจ้าของเว็บไซต์หรือบุคคลขอให้เราหยุดหรือลบบางอย่าง',
  keywords: ['ClawAI-ResearchBot', 'robots.txt', 'ตัวรวบรวมข้อมูล AI', 'ลบหน้าของฉันออกจากการวิจัยด้วย AI'],
};
