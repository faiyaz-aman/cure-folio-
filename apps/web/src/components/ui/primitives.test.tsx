import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Button, StatePanel, StatusBadge, Tabs, TabsContent, TabsList, TabsTrigger } from "./index";

describe("shared UI primitives", () => {
  it("renders status badges with explicit text labels", () => {
    render(<StatusBadge tone="warning" label="Needs review" role="status" />);
    expect(screen.getByRole("status")).toHaveTextContent("Needs review");
  });

  it("renders permission-denied state with alert role", () => {
    render(
      <StatePanel
        variant="denied"
        title="Access restricted"
        description="Schedulers cannot view scans."
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Access restricted");
  });

  it("switches tabs via keyboard/click interaction", async () => {
    const user = userEvent.setup();
    render(
      <Tabs defaultValue="a">
        <TabsList>
          <TabsTrigger value="a">First</TabsTrigger>
          <TabsTrigger value="b">Second</TabsTrigger>
        </TabsList>
        <TabsContent value="a">Panel A</TabsContent>
        <TabsContent value="b">Panel B</TabsContent>
      </Tabs>,
    );

    expect(screen.getByText("Panel A")).toBeVisible();
    await user.click(screen.getByRole("tab", { name: "Second" }));
    expect(screen.getByText("Panel B")).toBeVisible();
  });

  it("renders accessible buttons", () => {
    render(<Button variant="primary">Scan prescription</Button>);
    expect(
      screen.getByRole("button", { name: "Scan prescription" }),
    ).toBeEnabled();
  });
});
