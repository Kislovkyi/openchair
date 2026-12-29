import { expect, it } from "vitest";
import { cancelAllQuestion, cancelledText } from "./affected";

const mail = { hasEmail: true, phone: null };
const phone = { hasEmail: false, phone: "+493023125101" };
const nothing = { hasEmail: false, phone: null };

it("says that a client was told only if there was a way to do it", () => {
  expect(cancelledText(mail)).toContain("client told");
  expect(cancelledText(phone)).toContain("please call");
  expect(cancelledText(phone)).not.toContain("told");
  expect(cancelledText(nothing)).toBe("Cancelled. No email address or phone number");
});

it("asks with the number of clients who will not hear of it", () => {
  expect(cancelAllQuestion([mail, mail])).toBe("Cancel 2 open appointments? The clients get an email.");
  expect(cancelAllQuestion([mail, phone, mail])).toBe("Cancel 3 open appointments? 1 of the clients has no email address and will not be told.");
  expect(cancelAllQuestion([mail, phone, nothing])).toContain("2 of the clients have no email address");
  expect(cancelAllQuestion([phone, phone])).toContain("nobody is told");
});
