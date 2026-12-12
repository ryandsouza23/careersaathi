import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/cn';
import { useReadOnly } from '@/lib/readOnly';

type Variant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'navy';
type Size = 'sm' | 'md' | 'lg' | 'icon';

const variants: Record<Variant, string> = {
  primary: 'bg-teal-600 text-white hover:bg-teal-700 shadow-sm',
  navy: 'bg-navy-900 text-white hover:bg-navy-800 shadow-sm',
  secondary: 'bg-mint-100 text-teal-800 hover:bg-mint-200',
  outline: 'border border-line bg-white text-ink hover:bg-canvas',
  ghost: 'text-ink-soft hover:bg-navy-100/60 hover:text-ink',
  danger: 'bg-danger-ink text-white hover:bg-red-800 shadow-sm',
};
const sizes: Record<Size, string> = {
  sm: 'h-8 px-3 text-sm gap-1.5',
  md: 'h-10 px-4 text-sm gap-2',
  lg: 'h-12 px-6 text-base gap-2',
  icon: 'h-10 w-10',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  /** Keep enabled during read-only support sessions (for primary buttons that don't change data, like Print). */
  allowReadOnly?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'primary', size = 'md', loading, disabled, allowReadOnly, children, ...props }, ref) => {
    // During a read-only support session, the buttons that change things (primary and danger) turn off.
    const lockedForSupport = useReadOnly() && !allowReadOnly && (variant === 'primary' || variant === 'danger');
    return (
      <button
        ref={ref}
        {...props}
        disabled={disabled || loading || lockedForSupport}
        title={lockedForSupport ? 'Read-only while Raahi support is viewing this school' : props.title}
        className={cn(
          'inline-flex shrink-0 items-center justify-center rounded-lg font-medium transition-colors disabled:pointer-events-none disabled:opacity-55 [&_svg]:size-4',
          variants[variant],
          sizes[size],
          className,
        )}
      >
        {loading && <Loader2 className="animate-spin" aria-hidden />}
        {children}
      </button>
    );
  },
);
Button.displayName = 'Button';

/** Same styles for router links. */
export function buttonClasses(variant: Variant = 'primary', size: Size = 'md', className?: string) {
  return cn(
    'inline-flex shrink-0 items-center justify-center rounded-lg font-medium transition-colors [&_svg]:size-4',
    variants[variant],
    sizes[size],
    className,
  );
}
