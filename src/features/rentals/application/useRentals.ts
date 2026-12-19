import { useCallback, useEffect, useState } from "react";
import { wallTime } from "../domain/dates";
import type { EquipmentCommand } from "../domain/equipment";
import type { OpeningHours } from "../domain/openingHours";
import type { RentalData } from "../domain/rentals";
import type { StaffCommand, StaffCommandResult, StaffRentalService } from "./rentalService";
import { useRentalQuery } from "./useRentalQuery";

export function useRentals(service: StaffRentalService, enabled: boolean) {
  const [now, setNow] = useState(() => wallTime(new Date()));
  const loadWorkspace = useCallback(() => service.loadWorkspace(), [service]);
  const { data, failed, refresh } = useRentalQuery(enabled ? loadWorkspace : null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(wallTime(new Date())), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (enabled) return service.subscribe(refresh);
  }, [enabled, service, refresh]);

  async function dispatch(command: StaffCommand): Promise<StaffCommandResult> {
    try {
      const result = await service.execute(command);
      refresh();
      setNow(wallTime(new Date()));
      return result;
    } catch {
      return { error: "Couldn’t save the change. Try again." };
    }
  }

  async function reset() {
    try {
      await service.resetDemo();
      refresh();
      setNow(wallTime(new Date()));
      return null;
    } catch {
      return "Couldn’t reset the sample data.";
    }
  }
  async function saveHours(hours: OpeningHours) {
    try {
      const result = await service.saveOpeningHours(hours);
      if (!result) refresh();
      return result?.error ?? null;
    } catch {
      return "Couldn’t save the opening hours. Try again.";
    }
  }

  async function saveEquipment(command: EquipmentCommand) {
    try {
      const result = await service.saveEquipment(command);
      if (!result) refresh();
      return result?.error ?? null;
    } catch {
      return "Couldn’t save the equipment change. Try again.";
    }
  }

  return { data, now, dispatch, reset, saveHours, saveEquipment, failed, refresh };
}

export type RentalStore = Pick<ReturnType<typeof useRentals>, "now" | "dispatch" | "reset" | "saveHours"> & { data: RentalData };
