import { vi } from "vitest";

/** Stand-in for the @composio/core package. Install it with vi.mock("@composio/core", ...packageMock). */
export const fakeComposio = {
  ctor: vi.fn(),
  execute: vi.fn(),
  link: vi.fn(),
  list: vi.fn(),
  reset(): void {
    this.ctor.mockReset();
    this.execute.mockReset();
    this.link.mockReset();
    this.list.mockReset();
  },
};

export const packageMock = () => ({
  Composio: class {
    tools = { execute: fakeComposio.execute };
    connectedAccounts = { link: fakeComposio.link, list: fakeComposio.list };
    constructor(opts: unknown) {
      fakeComposio.ctor(opts);
    }
  },
});

export const named = (name: string, message = name): Error => {
  const e = new Error(message);
  e.name = name;
  return e;
};
