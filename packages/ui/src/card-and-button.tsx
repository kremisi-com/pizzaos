import type { ButtonHTMLAttributes, PropsWithChildren, ReactElement } from "react";

const CARD_STYLE = {
  border: "1px solid var(--pizzaos-color-border)",
  borderRadius: "var(--pizzaos-radius-card)",
  padding: "18px",
  backgroundColor: "var(--pizzaos-color-background-accent)",
  boxShadow: "var(--pizzaos-elevation-card)",
  minWidth: 0
} as const;

const SECTION_TITLE_STYLE = {
  margin: "0 0 10px",
  fontSize: "1.125rem"
} as const;

const BUTTON_VARIANT_STYLE: Record<ButtonVariant, Readonly<Record<string, string>>> = {
  primary: {
    backgroundColor: "var(--pizzaos-color-primary)",
    color: "var(--pizzaos-color-primary-foreground)",
    border: "1px solid var(--pizzaos-color-primary)",
    boxShadow: "0 10px 20px rgba(var(--pizzaos-color-primary-rgb), 0.18)"
  },
  secondary: {
    backgroundColor: "var(--pizzaos-color-background-accent)",
    color: "var(--pizzaos-color-foreground)",
    border: "1px solid var(--pizzaos-color-border)"
  },
  ghost: {
    backgroundColor: "transparent",
    color: "var(--pizzaos-color-foreground-muted)",
    border: "1px solid transparent"
  }
};

export interface ShellCardProps extends PropsWithChildren
{
  readonly title: string;
}

export function ShellCard(props: ShellCardProps): ReactElement
{
  return (
    <Card title={props.title}>
      {props.children}
    </Card>
  );
}

export type ButtonVariant = "primary" | "secondary" | "ghost";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>
{
  readonly variant?: ButtonVariant;
}

export function Button(props: ButtonProps): ReactElement
{
  const {
    children,
    variant = "primary",
    style,
    type = "button",
    ...buttonProps
  } = props;

  return (
    <button
      type={type}
      style={{
        padding: "10px 14px",
        fontFamily: "inherit",
        borderRadius: "var(--pizzaos-radius-control)",
        cursor: "pointer",
        fontWeight: 700,
        transition: "background-color 180ms ease, border-color 180ms ease, transform 180ms ease",
        ...BUTTON_VARIANT_STYLE[variant],
        ...style
      }}
      {...buttonProps}
    >
      {children}
    </button>
  );
}

export interface CardProps extends PropsWithChildren
{
  readonly title?: string;
  readonly subtitle?: string;
}

export function Card(props: CardProps): ReactElement
{
  return (
    <article style={CARD_STYLE}>
      {props.title ? <h2 style={SECTION_TITLE_STYLE}>{props.title}</h2> : null}
      {props.subtitle ? <p style={{ marginTop: 0, marginBottom: "14px" }}>{props.subtitle}</p> : null}
      <div>{props.children}</div>
    </article>
  );
}
