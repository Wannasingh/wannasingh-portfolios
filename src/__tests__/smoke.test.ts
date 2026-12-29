import { describe, it, expect } from "vitest";
describe('Smoke Test', () => {
  it('should pass', () => {
    expect(process.env).toBeDefined();
  });
});
