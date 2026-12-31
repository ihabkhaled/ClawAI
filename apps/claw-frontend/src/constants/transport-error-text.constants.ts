import { Locale } from '@/enums/locale.enum';
import type { TransportErrorText } from '@/types/transport-error.types';

/**
 * The two sentences the API client writes itself. They live here, not in the dictionaries, because
 * the client runs outside React and must not pull thirteen dictionaries into the bundle.
 */
export const TRANSPORT_ERROR_TEXT: Readonly<Record<Locale, TransportErrorText>> = {
  [Locale.EN]: {
    server: 'An unexpected server error occurred. Please try again later.',
    network: 'Network error',
  },
  [Locale.AR]: {
    server: 'حدث خطأ غير متوقع في الخادم. حاول مرة أخرى لاحقًا.',
    network: 'خطأ في الشبكة',
  },
  [Locale.DE]: {
    server: 'Ein unerwarteter Serverfehler ist aufgetreten. Bitte versuche es später erneut.',
    network: 'Netzwerkfehler',
  },
  [Locale.ES]: {
    server: 'Se ha producido un error inesperado en el servidor. Inténtalo de nuevo más tarde.',
    network: 'Error de red',
  },
  [Locale.FA]: {
    server: 'خطای غیرمنتظره‌ای در سرور رخ داد. لطفاً بعداً دوباره امتحان کنید.',
    network: 'خطای شبکه',
  },
  [Locale.FR]: {
    server: 'Une erreur inattendue du serveur est survenue. Réessayez plus tard.',
    network: 'Erreur réseau',
  },
  [Locale.HI]: {
    server: 'सर्वर पर अनपेक्षित त्रुटि हुई। कृपया बाद में फिर कोशिश करें।',
    network: 'नेटवर्क त्रुटि',
  },
  [Locale.IT]: {
    server: 'Si è verificato un errore imprevisto del server. Riprova più tardi.',
    network: 'Errore di rete',
  },
  [Locale.JA]: {
    server: 'サーバーで予期しないエラーが発生しました。しばらくしてからもう一度お試しください。',
    network: 'ネットワークエラー',
  },
  [Locale.PT]: {
    server: 'Ocorreu um erro inesperado no servidor. Tente novamente mais tarde.',
    network: 'Erro de rede',
  },
  [Locale.RU]: {
    server: 'Произошла непредвиденная ошибка сервера. Повторите попытку позже.',
    network: 'Ошибка сети',
  },
  [Locale.TH]: {
    server: 'เกิดข้อผิดพลาดที่ไม่คาดคิดบนเซิร์ฟเวอร์ โปรดลองอีกครั้งในภายหลัง',
    network: 'เครือข่ายขัดข้อง',
  },
  [Locale.ZH]: { server: '服务器发生意外错误，请稍后再试。', network: '网络错误' },
};
