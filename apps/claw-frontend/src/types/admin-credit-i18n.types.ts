/** `adminCredit.*`: the admin "Add or remove credit" page (`/admin/credit`). */
export type AdminCreditTranslation = {
  title: string;
  description: string;
  form: {
    title: string;
    userId: string;
    userIdHint: string;
    amount: string;
    amountHint: string;
    reason: string;
    reasonHint: string;
    submit: string;
    submitting: string;
  };
  wallet: {
    title: string;
    empty: string;
    purchased: string;
    grant: string;
    reserved: string;
    available: string;
  };
  adjustSucceeded: string;
  adjustFailed: string;
  userNotFound: string;
};

export type AdminCreditLocaleTranslation = {
  navigationLabel: string;
  admin: AdminCreditTranslation;
};
