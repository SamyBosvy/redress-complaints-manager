import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "./accordion";

const page = (forceMount?: true) =>
  renderToString(
    <Accordion type="single" collapsible>
      <AccordionItem value="a">
        <AccordionTrigger>Is this a real product?</AccordionTrigger>
        <AccordionContent {...(forceMount ? { forceMount } : {})}>
          A portfolio demo.
        </AccordionContent>
      </AccordionItem>
    </Accordion>,
  );

describe("AccordionContent", () => {
  it("leaves closed answers out of the HTML by default", () => {
    expect(page()).not.toContain("A portfolio demo.");
  });

  it("with forceMount keeps closed answers in the HTML but hidden on screen", () => {
    const html = page(true);
    expect(html).toContain("A portfolio demo.");
    expect(html).toMatch(/data-state="closed"/);
    expect(html).toContain("data-[state=closed]:hidden");
  });
});
