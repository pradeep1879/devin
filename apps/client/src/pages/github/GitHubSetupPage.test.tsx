import { afterEach, expect, mock, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const post = mock(async () => ({ data: { installation: { installationId: "123" } } }));
mock.module("../../services/api/client", () => ({ api: { post } }));
const { GitHubSetupPage } = await import("./GitHubSetupPage");

afterEach(() => { cleanup(); post.mockClear(); });

test("sends GitHub setup callback details to the authenticated backend", async () => {
  render(createElement(MemoryRouter, { initialEntries: ["/github/setup?installation_id=123&setup_action=install&state=signed-state"] },
    createElement(Routes, null,
      createElement(Route, { path: "/github/setup", element: createElement(GitHubSetupPage) }),
      createElement(Route, { path: "/", element: createElement("p", null, "Workspace") }),
    ),
  ));

  expect(await screen.findByText("Workspace")).toBeTruthy();
  expect(post).toHaveBeenCalledWith("/github/callback", {
    installationId: "123", setupAction: "install", state: "signed-state",
  });
});
