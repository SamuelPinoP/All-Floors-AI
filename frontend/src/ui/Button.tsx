import type { AnchorHTMLAttributes, ButtonHTMLAttributes, MouseEventHandler, ReactNode } from "react";
import "./Button.css";

type Kind = "plain" | "main" | "quiet" | "danger";

interface Look {
  kind?: Kind;
  large?: boolean;
  wide?: boolean;
}

function look({ kind = "plain", large, wide }: Look, extra = "", className = ""): string {
  return ["button", kind !== "plain" && `button--${kind}`, large && "button--large", wide && "button--wide", extra, className]
    .filter(Boolean)
    .join(" ");
}

/**
 * A button that can't be used right now, usually because something is being saved.
 * It keeps the keyboard focus: with the browser's own `disabled`, the focus would be lost on every save.
 */
export function pressable(disabled: boolean | undefined, onClick?: MouseEventHandler<HTMLButtonElement>) {
  return { "aria-disabled": disabled || undefined, onClick: disabled ? undefined : onClick };
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & Look;

export function Button({ kind, large, wide, className, type = "button", disabled, onClick, ...rest }: ButtonProps) {
  return <button type={type} className={look({ kind, large, wide }, "", className)} {...rest} {...pressable(disabled, onClick)} />;
}

type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & Look;

/** A download or an outside page that looks like a button. */
export function ButtonLink({ kind, large, wide, className, children, ...rest }: LinkProps) {
  return <a className={look({ kind, large, wide }, "", className)} {...rest}>{children}</a>;
}

type IconButtonProps = Omit<ButtonProps, "aria-label" | "title" | "wide"> & {
  /** What the button does. Screen readers hear it and the tooltip shows it. */
  label: string;
  /** The keyboard shortcut, shown after the label. */
  keys?: string;
  tip?: "top" | "right" | "bottom" | "left";
  children: ReactNode;
};

export function IconButton({
  label, keys, tip = "bottom", kind = "quiet", large, className, type = "button", disabled, onClick, children, ...rest
}: IconButtonProps) {
  return (
    <button type={type} className={look({ kind, large }, "button--icon", className)} aria-label={label}
      aria-keyshortcuts={keys?.replace("Ctrl ", "Control+").replace("Del", "Delete")} {...rest} {...pressable(disabled, onClick)}>
      {children}
      <span className={`button__tip button__tip--${tip}`} aria-hidden="true">
        {label}
        {keys && <kbd>{keys}</kbd>}
      </span>
    </button>
  );
}

export function Spinner() {
  return <span className="spinner" aria-hidden="true" />;
}
