import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { ProtectedRoute } from "./ProtectedRoute";

test("does not render protected content when there is no session", () => {
  const html = renderToString(
    createElement(
      MemoryRouter,
      { initialEntries: ["/"] },
      createElement(
        Routes,
        null,
        createElement(Route, {
          path: "/",
          element: createElement(ProtectedRoute, {
            session: null,
            children: createElement("p", null, "Private workspace"),
          }),
        }),
      ),
    ),
  );

  expect(html).not.toContain("Private workspace");
});
