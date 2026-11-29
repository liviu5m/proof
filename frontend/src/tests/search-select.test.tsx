import { render, screen, fireEvent } from "./test-utils";
import { describe, it, expect, vi } from "vitest";
import React from "react";
import SearchSelect from "../components/SearchSelect";

const options = [
  { id: 1, label: "Alpha" },
  { id: 2, label: "Beta" },
];

function setup(onChange = vi.fn(), onSearch = vi.fn()) {
  render(
    <SearchSelect
      value={null}
      onChange={onChange}
      options={options}
      search=""
      onSearch={onSearch}
      ariaLabel="Select dataset"
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Select dataset" }));
  return { onChange, onSearch, input: screen.getByPlaceholderText("Search...") };
}

describe("SearchSelect", () => {
  it("opens a listbox of options", () => {
    setup();
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    expect(screen.getAllByRole("option")).toHaveLength(2);
  });

  it("selects the highlighted option with arrows and Enter", () => {
    const { onChange, input } = setup();
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith(2);
  });

  it("closes on Escape", () => {
    const { input } = setup();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("sends typed search text to the parent", () => {
    const { onSearch, input } = setup();
    fireEvent.change(input, { target: { value: "bet" } });
    expect(onSearch).toHaveBeenCalledWith("bet");
  });
});
