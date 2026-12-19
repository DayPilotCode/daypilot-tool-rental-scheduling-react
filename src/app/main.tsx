import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter";
import App from "./App";
import { browserRentalService } from "../features/rentals/infrastructure/browserStore";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing application root.");
createRoot(root).render(<App rentalService={browserRentalService} />);
