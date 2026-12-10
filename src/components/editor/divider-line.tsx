import { dividerAttrs, dividerCss } from "../../lib/divider";
import type { Block } from "../../lib/model";

/** The divider as it looks on the page. It isn't text, so no text editor:
 * select the block and use Line style to change it. */
export function DividerLine({ block }: { block: Block }) {
  return (
    <div className="divider-block" data-divider>
      <hr className="divider-line" style={dividerCss(dividerAttrs(block))} />
    </div>
  );
}
