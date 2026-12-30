import type { RemoteNetworkRouteState } from "@openbot/contracts/ipc";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SettingsPreferredLanAddresses } from "./SettingsPreferredLanAddresses";

const initialState: RemoteNetworkRouteState = {
  route: "private",
  tailscaleConnected: false,
  preferredLanAddresses: ["192.168.1.10"],
  incomingConnections: [
    {
      id: "peer-1",
      sessionId: "session-1",
      path: "p2p",
      deviceAddress: null,
      hostAddress: "192.168.1.10",
      preferred: true,
    },
  ],
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("LAN connection settings", () => {
  it("preserves an incoming card across polls and updates its addresses in place", async () => {
    const refreshed = structuredClone(initialState);
    const connection = refreshed.incomingConnections?.[0];
    if (!connection) throw new Error("Missing fixture connection");
    connection.deviceAddress = "192.168.1.20";
    const load = vi.fn().mockResolvedValueOnce(initialState).mockResolvedValueOnce(refreshed);
    vi.useFakeTimers();
    render(() => <SettingsPreferredLanAddresses load={load} save={vi.fn()} devices={[]} />);
    await vi.advanceTimersByTimeAsync(0);
    flush();

    const region = screen.getByRole("region", { name: "Incoming device connections" });
    const card = within(region).getByRole("listitem");
    expect(card).toHaveTextContent("Client: IP not available");
    expect(card).toHaveTextContent("Server: 192.168.1.10");

    await vi.advanceTimersByTimeAsync(2_000);
    flush();
    expect(load).toHaveBeenCalledTimes(2);
    expect(within(region).getByRole("listitem")).toBe(card);
    expect(card).toHaveTextContent("Client: 192.168.1.20");
  });

  it("adds and removes individual addresses before saving the list", async () => {
    const save = vi.fn(async (addresses: string[]) => ({ ...initialState, preferredLanAddresses: addresses }));
    render(() => <SettingsPreferredLanAddresses load={async () => initialState} save={save} devices={[]} />);

    fireEvent.click(await screen.findByRole("button", { name: "Add address" }));
    const dialog = await screen.findByRole("dialog", { name: "Add address" });
    const input = within(dialog).getByRole("textbox", { name: "IP address or host name" });
    const add = within(dialog).getByRole("button", { name: "Add" });
    fireEvent.input(input, { target: { value: "192.168.1.10" } });
    fireEvent.click(add);
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("This address is already on the list.");

    fireEvent.input(input, { target: { value: "MAC-MINI.LOCAL" } });
    fireEvent.click(add);
    const addresses = await screen.findByRole("region", { name: "Preferred LAN addresses" });
    expect(await within(addresses).findByText("mac-mini.local")).toBeInTheDocument();
    fireEvent.click(within(addresses).getByRole("button", { name: "Remove 192.168.1.10" }));
    await waitFor(() => expect(within(addresses).queryByText("192.168.1.10")).not.toBeInTheDocument());
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    flush();
    expect(save).toHaveBeenCalledWith(["mac-mini.local"], false);
  });
});
