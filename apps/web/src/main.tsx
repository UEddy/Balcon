/**
 * Entry point, kept tiny on purpose. The app (React and every page) loads as
 * a separate chunk, so the browser finishes parsing and styling the document
 * in one short task and evaluates React in another, instead of one long task
 * that blocks the main thread on slower phones. The stylesheet stays here so
 * it is a link in the document head and the page never paints unstyled.
 */
import "./styles.css";

void import("./boot");
