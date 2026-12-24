import { describe, expect, it } from "vitest";
import { boardSteps } from "../src/board.ts";

describe("boardSteps", () => {
  it("reads each card's step titles in order, a card without steps as none", () => {
    const text = JSON.stringify({ cards: [{ id: 7, tasks: [{ title: "a", done: true }, { title: "b" }] }, { id: 3 }] });
    expect(boardSteps(text)).toEqual(
      new Map([
        [7, ["a", "b"]],
        [3, []],
      ]),
    );
  });
  it.each([
    ["not JSON", "{"],
    ["no cards", "{}"],
    ["cards not a list", '{"cards":{}}'],
    ["a card not an object", '{"cards":[1]}'],
    ["a card without its number", '{"cards":[{"tasks":[]}]}'],
    ["a card's number not whole", '{"cards":[{"id":1.5}]}'],
    ["steps not a list", '{"cards":[{"id":1,"tasks":{}}]}'],
    ["a step not an object", '{"cards":[{"id":1,"tasks":["a"]}]}'],
    ["a step without its title", '{"cards":[{"id":1,"tasks":[{"done":true}]}]}'],
    ["a card twice", '{"cards":[{"id":1},{"id":1}]}'],
    ["null", "null"],
  ])("refuses %s", (_kind, text) => {
    expect(boardSteps(text)).toBeUndefined();
  });
});
