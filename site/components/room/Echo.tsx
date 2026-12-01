import type { JSX } from "react";

/** Display text with the offset outline echo. Both copies share a grid cell, so they wrap alike. */
export default function Echo({
  as: Tag = "p",
  className,
  text,
  id,
  tabIndex,
}: {
  as?: "h1" | "h2" | "p";
  className: string;
  text: string;
  id?: string;
  tabIndex?: number;
}): JSX.Element {
  return (
    <Tag className={`echo ${className}`} id={id} tabIndex={tabIndex}>
      <span className="echo-back" aria-hidden="true">
        {text}
      </span>
      <span>{text}</span>
    </Tag>
  );
}
