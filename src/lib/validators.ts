export function isValidEmail(email: string): boolean {
  if (!email || typeof email !== 'string') return false;
  if (email.length > 190) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

const USERNAME_MIN_LENGTH = 3;
const USERNAME_MAX_LENGTH = 30;

export function isValidUsername(username: string): boolean {
  if (!username || typeof username !== 'string') return false;
  const trimmed = username.trim();
  if (trimmed === '') return false;
  if (trimmed.includes('@') || trimmed.includes('.')) return false;
  if (!/^[a-zA-Z0-9_\u0600-\u06FF]+$/.test(trimmed)) return false;
  const len = [...trimmed].length;
  if (len < USERNAME_MIN_LENGTH || len > USERNAME_MAX_LENGTH) return false;
  if (/^[0-9]+$/.test(trimmed)) return false;
  return true;
}

export function getUsernameValidationMessage(username: string): string {
  if (!username) return 'اسم المستخدم مطلوب';
  if (username.includes('@') || username.includes('.')) {
    return 'لا يمكن استخدام البريد الإلكتروني كاسم مستخدم';
  }
  if (!/^[a-zA-Z0-9_\u0600-\u06FF]+$/.test(username)) {
    return 'اسم المستخدم لا يقبل الرموز';
  }
  const len = [...username].length;
  if (len < USERNAME_MIN_LENGTH) return `اسم المستخدم يجب أن يكون ${USERNAME_MIN_LENGTH} أحرف على الأقل`;
  if (len > USERNAME_MAX_LENGTH) return `اسم المستخدم يجب ألا يتجاوز ${USERNAME_MAX_LENGTH} حرفاً`;
  if (/^[0-9]+$/.test(username)) return 'اسم المستخدم لا يمكن أن يكون أرقاماً فقط';
  return 'اسم المستخدم غير صالح';
}

export const PASSWORD_MIN_LENGTH = 8;

export function isValidPassword(password: string): { valid: boolean; message?: string } {
  if (!password || password.length < PASSWORD_MIN_LENGTH) {
    return { valid: false, message: `كلمة المرور يجب أن تكون ${PASSWORD_MIN_LENGTH} أحرف على الأقل` };
  }
  if (!/[a-zA-Z]/.test(password)) {
    return { valid: false, message: 'كلمة المرور يجب أن تحتوي على أحرف' };
  }
  if (!/[0-9]/.test(password)) {
    return { valid: false, message: 'كلمة المرور يجب أن تحتوي على أرقام' };
  }
  return { valid: true };
}