import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, type HTMLAttributes } from 'react';

type Props = HTMLAttributes<HTMLElement> & {
  /** Font size in px the text starts from; the box shrinks it only when its text would not fit. */
  base: number;
  min?: number;
  /** Changes whenever the text or the box size changes, so the size is measured again. */
  fitKey: string;
  as?: 'div' | 'button';
  type?: 'button';
};

const overflows = (el: HTMLElement) => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1;

/**
 * A box of fixed size (a card or block inside the SVG map) whose text is always shown in full: rather than clipping,
 * overlapping the next line or cutting with an ellipsis, it lowers its font size until everything fits.
 * Children size themselves in em, so they shrink together.
 */
export const FitText = forwardRef<HTMLElement, Props>(function FitText({ as = 'div', base, min = base * 0.35, fitKey, style, ...rest }, outer) {
  const ref = useRef<HTMLElement>(null);
  useImperativeHandle(outer, () => ref.current!);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let size = base;
    el.style.fontSize = `${size}px`;
    for (let i = 0; i < 40 && size > min && overflows(el); i += 1) {
      size = Math.max(min, size * 0.93);
      el.style.fontSize = `${size}px`;
    }
  }, [base, min, fitKey]);
  const Tag = as as 'div';
  return <Tag ref={ref as React.Ref<HTMLDivElement>} style={{ ...style, fontSize: `${base}px` }} {...rest} />;
});
