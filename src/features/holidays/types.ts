/**
 * 공공데이터 공휴일 정보
 */
export interface HolidaySourceItem {
    holiday_date: string;
    holiday_name: string;
    holiday_seq: number;
    date_kind: string;
    is_holiday: "Y" | "N";
}


/**
 * 공휴일 조회 응답 데이터
 */
export interface Holiday extends HolidaySourceItem {
    holiday_id: number;
}