import "./frame.css";
import { app, catchLinks } from "./frame";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { SalonTime } from "@/components/salon-time";
import { DayCalendar } from "@/components/admin/calendar";

const first = await app.calendar(app.day);

function Calendar() {
  const [{ board, week, catalog }, setData] = useState(first);
  const [visit, setVisit] = useState(0);

  useEffect(() => {
    catchLinks(() => {});
    Object.assign(window, {
      async show(date: string) {
        setData(await app.calendar(date));
        setVisit((v) => v + 1);
      },
    });
  }, []);

  return <DayCalendar key={visit} board={board} week={week} catalog={catalog} myStaffId={null} canManageAll pref={{ view: "grid", staff: "all" }} />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <SalonTime timeZone={first.board.timezone}>
      <Calendar />
    </SalonTime>
  </StrictMode>,
);
app.calendarReady(window);
