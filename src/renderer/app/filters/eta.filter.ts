import moment from "moment";

const MONTH_IN_SECONDS = 60 * 60 * 24 * 30;

export class EtaFilter {
    public static getInstance() {
        return () => new EtaFilter().transform;
    }

    public transform = (value: string | number, reportsLongEta = false): string => {
        const seconds = Number(value);

        if (!Number.isFinite(seconds) || seconds < 1 || (reportsLongEta ? seconds >= 31557600 : seconds > MONTH_IN_SECONDS)) {
            return "";
        }

        return moment().to(moment().add(seconds, "seconds"), true);
    };
}
