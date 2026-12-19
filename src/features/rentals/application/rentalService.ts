import type { Asset, Category } from "../domain/fleet.ts";
import type { EquipmentCommand } from "../domain/equipment.ts";
import type { DateAvailability, NextAvailabilityRequest, NextAvailabilityResult } from "../domain/modelAvailability.ts";
import type { OpeningHours } from "../domain/openingHours.ts";
import type { Command, Maintenance, ModelReservationInput, RentalData, Reservation, ReservationInput } from "../domain/rentals.ts";

type ServiceError = { error: string };
type RentalTimes = Pick<ModelReservationInput, "start" | "end">;

export type StaffCommand = Exclude<Command, { type: "reserve" | "reserve-model" }>
  | { type: "reserve"; input: ReservationInput };
export type StaffCommandResult = { reservation: Reservation } | { maintenance: Maintenance } | ServiceError;

export type CalendarRange = { startDate: string; endDate: string };
export type PublicCatalog = { models: Asset[]; categories: readonly Category[] };
export type PublicCalendar = { days: Record<string, DateAvailability>; openingHours: OpeningHours };
export type RentalQuote = {
  availableUnits: number;
  periodError: string | null;
  suggested: RentalTimes | null;
};
export type BookingConfirmation = Pick<Reservation, "id" | "start" | "end" | "customer"> & { equipmentName: string };

export interface RentalChanges {
  // Invalidate reads when data changes outside the current view.
  subscribe(onChange: () => void): () => void;
}

export interface StaffRentalService extends RentalChanges {
  loadWorkspace(): Promise<RentalData>;
  findNextAvailable(modelId: string, request: NextAvailabilityRequest): Promise<NextAvailabilityResult>;
  execute(command: StaffCommand): Promise<StaffCommandResult>;
  saveEquipment(command: EquipmentCommand): Promise<ServiceError | null>;
  saveOpeningHours(hours: OpeningHours): Promise<ServiceError | null>;
  resetDemo(): Promise<void>;
}

export interface PublicRentalService extends RentalChanges {
  loadCatalog(): Promise<PublicCatalog>;
  // The range includes startDate and excludes endDate.
  loadCalendar(modelId: string, range: CalendarRange): Promise<PublicCalendar>;
  quote(modelId: string, times: RentalTimes): Promise<RentalQuote>;
  reserve(modelId: string, input: ModelReservationInput): Promise<{ confirmation: BookingConfirmation } | ServiceError>;
}

export interface RentalService {
  staff: StaffRentalService;
  publicBooking: PublicRentalService;
}
