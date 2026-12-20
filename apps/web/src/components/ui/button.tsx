import type { ButtonHTMLAttributes } from 'react';
import './ui.css';
type Variant = 'default' | 'destructive' | 'outline' | 'secondary' | 'ghost' | 'link';
type Size = 'default' | 'sm' | 'lg' | 'icon';
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> { variant?: Variant; size?: Size; }
export function Button({ className = '', variant = 'default', size = 'default', type = 'button', ...props }: ButtonProps) {
  return <button type={type} className={['ui-button', `ui-button-${variant}`, `ui-button-${size}`, className].filter(Boolean).join(' ')} {...props} />;
}