import { describe, expect, it } from "vitest";
import {
  catalogQuoteItem,
  listPriceDiffers,
  prepareQuote,
} from "../src/lib/quote-model";
import { ItemSchema } from "../src/lib/model";

const build = ItemSchema.parse({
  id: crypto.randomUUID(),
  sku: "build",
  name: "Website Build — Own It Now",
  amount: 275000,
  interval: "one_time",
  variable_price: true,
});

describe("products whose price varies by proposal (owner, 30 Nov)", () => {
  it("carries the lowest price onto the quote line", () => {
    const line = catalogQuoteItem(build, 0, crypto.randomUUID(), []);
    expect(line.sublines[0]).toMatchObject({
      amount: 275000,
      list_amount: 275000,
      list_floor: true,
    });
  });

  it("only flags a price below the lowest price", () => {
    const at = {
      amount: 275000,
      list_amount: 275000,
      list_floor: true as const,
    };
    expect(listPriceDiffers({ ...at, amount: 325000 })).toBe(false);
    expect(listPriceDiffers(at)).toBe(false);
    expect(listPriceDiffers({ ...at, amount: 250000 })).toBe(true);
    // A fixed-price product still flags any change.
    expect(listPriceDiffers({ amount: 325000, list_amount: 275000 })).toBe(
      true,
    );
    expect(listPriceDiffers({ amount: 1, list_amount: null })).toBe(false);
  });

  it("marks a line Claude priced above the lowest price as fine", () => {
    const line = catalogQuoteItem(build, 0, crypto.randomUUID(), []);
    line.sublines[0].amount = 325000;
    const [prepared] = prepareQuote([line], [build], true);
    expect(prepared.sublines[0]).toMatchObject({
      amount: 325000,
      list_amount: 275000,
      list_floor: true,
    });
    expect(listPriceDiffers(prepared.sublines[0])).toBe(false);
  });
});
