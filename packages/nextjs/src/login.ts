/** `npx intent-search login`: this machine, logged in from the console. */
import { spawn } from "node:child_process";
import { hostname } from "node:os";
import { keepToken, LoginError, request } from "./account.js";

interface Started {
  device_code: string;
  user_code: string;
  verify_url: string;
  expires_in: number;
  interval: number;
}

type Answer = { status: "pending" | "denied" | "expired" } | { status: "approved"; account: { email: string }; token: string };

/** Opens a page in the browser. Whether one opened cannot be known, so the link is printed as well. */
function openPage(url: string): void {
  // The address came from the network, and goes to the system as something to open.
  if (!/^https?:\/\//.test(url)) return;
  const [command, args] =
    process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["rundll32", ["url.dll,FileProtocolHandler", url]] : ["xdg-open", [url]];
  const child = spawn(command as string, args as string[], { stdio: "ignore", detached: true });
  child.on("error", () => {});
  child.unref();
}

export interface LoginOptions {
  /** The API's address. */
  api: string;
  /** Open the browser as well as printing the link. */
  open: boolean;
  say: (line?: string) => void;
}

/** Asks to be logged in, waits for the answer in the console, and keeps the login on this machine. */
export async function login({ api, open, say }: LoginOptions): Promise<void> {
  const url = `${api}/cli/login`;
  let started: Started;
  try {
    // What the console calls this terminal, so a person can tell two apart.
    const device = hostname().replace(/\.local$/i, "").slice(0, 80);
    started = await request<Started>("POST", url, { body: { device } });
  } catch (error) {
    if (error instanceof LoginError) throw error;
    throw new LoginError(`${url} could not be reached: ${error instanceof Error ? error.message : String(error)}`);
  }
  say("Open this page, and check that it shows the same code:");
  say();
  say(`  ${started.user_code}`);
  say(`  ${started.verify_url}`);
  say();
  say(`Waiting for your answer, for ${Math.round(started.expires_in / 60)} minutes at most`);
  if (open) openPage(started.verify_url);

  const until = Date.now() + started.expires_in * 1000;
  let answer: Answer = { status: "pending" };
  while (answer.status === "pending" && Date.now() < until) {
    await new Promise((done) => setTimeout(done, started.interval * 1000));
    try {
      answer = await request<Answer>("POST", `${url}/wait`, { body: { device_code: started.device_code } });
    } catch (error) {
      // A laptop that slept, a network that changed. The code is still good.
      if (error instanceof LoginError) throw error;
    }
  }
  if (answer.status === "denied") throw new LoginError("Cancelled in the console. Nothing was written");
  if (answer.status !== "approved") throw new LoginError("The code ran out. Run it again for a new one: npx intent-search login");
  await keepToken(api, answer.token);
}
