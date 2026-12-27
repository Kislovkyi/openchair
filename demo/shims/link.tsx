import type { ComponentProps } from "react";

/** A plain link. The frames catch clicks on their own pages, see src/frame.ts. */
export default function Link(props: ComponentProps<"a">) {
  return <a {...props} />;
}
