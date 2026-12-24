import { L } from "../i18n.ts";
import { findKeys } from "./shortcuts.ts";

export type TourStep = { id: string; targets: string[]; title: string; text: string };

/**
 * What the tour says, step by step. On a phone the drawing is a list of beds and
 * machines by zone, without places or numbers of its own (`listed`), so nothing
 * is said of them there; keys are named where there is a keyboard.
 */
export function tourSteps({ listed, keyboard }: { listed: boolean; keyboard: boolean }): TourStep[] {
  return [
    {
      id: "readings",
      targets: [".con-readouts"],
      title: L("구역마다 지금 값", "Each zone's readings now"),
      text: L("값 아래 초록 선이 재배 기준이고 그 위의 눈금이 지금 값입니다. 항목 이름을 누르면 지난 변화를 봅니다.", "The green rule is the farm's range and the tick on it is the value now. Press a reading's name to see how it moved."),
    },
    {
      id: "plan",
      targets: [".con-plan svg", ".con-list"],
      title: L("우리 농장 배치도", "Plan of your farm"),
      text: listed
        ? L("구역마다 베드와 설비를 모아 놓았습니다. 초록 막대는 작물이 자란 정도, 주황은 살펴볼 곳, 빨강은 바로 볼 곳입니다.", "Each zone's beds and equipment together. A green bar shows how far the plants have grown, amber needs a look, red needs one now.")
        : L("베드와 설비가 실제로 있는 자리입니다. 회색은 평소 상태, 주황은 살펴볼 곳, 빨강은 바로 볼 곳입니다.", "Beds and equipment stand where they really are. Gray is as usual, amber needs a look, red needs one now."),
    },
    {
      id: "brief",
      targets: [".fm-brief-panel"],
      title: L("AI 브리핑", "The AI brief"),
      text: listed
        ? L("급한 순서로 볼 곳을 고르고 이유와 할 일을 함께 적습니다. 옆 탭에는 오늘 작업과 인수인계가 있습니다.", "Where to look, most urgent first, with the reason and what to do. Today's work and the shift handover are on the next tabs.")
        : L("급한 순서로 볼 곳을 고르고 이유와 할 일을 함께 적습니다. 번호는 배치도의 번호와 같습니다. 옆 탭에는 오늘 작업과 인수인계가 있습니다.", "Where to look, most urgent first, with the reason and what to do. The numbers match those on the plan. Today's work and the shift handover are on the next tabs."),
    },
    {
      id: "bed",
      targets: [".fm-pb.is-planted", ".con-list-beds button.is-planted", ".fm-pb", ".con-list-beds button"],
      title: L("베드를 누르면", "Press a bed"),
      text: L("그 베드의 작물과 재배 기간, 구역의 값과 설비, 지난 기록을 한곳에서 봅니다. 초록은 작물이 있는 단입니다.", "Its crop and schedule, the zone's readings and equipment, and its records, in one place. Green is a planted tier."),
    },
    {
      id: "device",
      targets: [".fm-pd-ventilation_fan.is-on", ".fm-pd.is-on", ".fm-pd", ".con-list details > summary", ".con-list-device"],
      title: L("설비를 누르면", "Press a device"),
      text: L("지금 상태를 보고 조절합니다. 바꿀 내용을 확인하고 허용해야 명령이 나갑니다.", "See its state and adjust it. Nothing is sent until you have reviewed the change and allowed it."),
    },
    {
      id: "alert",
      targets: [".con-alarm"],
      title: L("경보", "Alerts"),
      text: L("아직 풀리지 않은 경보 수입니다. 누르면 무엇이 언제부터 이상한지, 누가 확인했는지 봅니다.", "How many are still open. Press it to see what is wrong, since when, and who has seen it."),
    },
    {
      id: "screens",
      targets: [".con-nav", ".con-tabbar"],
      title: L("다른 화면", "The other screens"),
      text: L("환경은 값의 변화, 설비는 운전 상태, 재배는 작물과 수확, 카메라는 화면과 AI 판독, 기록은 지난 일, 자료실은 재배 자료입니다.", "Climate shows how readings moved, Equipment what is running, Crops the planting and harvest, Cameras the pictures and what the AI read, Log what happened, Library the growing guides."),
    },
    {
      id: "find",
      targets: [".con-search"],
      title: L("찾기", "Search"),
      text: [L("베드, 설비, 측정값, 자료를 이름으로 바로 엽니다.", "Open any bed, device, reading or guide by name."), ...(keyboard ? [L(`키보드로는 ${findKeys()}입니다.`, `From the keyboard, ${findKeys()}.`)] : [])].join(" "),
    },
    {
      id: "advisor",
      targets: [".con-chat-btn", ".con-chat-tab"],
      title: L("AI 상담", "The AI advisor"),
      text: L("지금 보는 자리의 값과 재배 자료를 읽고 출처와 함께 답합니다. 값이 바뀌면 답도 다시 확인합니다.", "Reads the values at the place you are on and the growing guides, and answers with its sources. When the values change, the answer is checked again."),
    },
  ];
}
