import { AddressBookPanel } from "./AddressBookPanel";

type ProfileAccountPanelProps = {
  onNotice: (type: "success" | "error", text: string) => void;
};

export function ProfileAccountPanel({ onNotice }: ProfileAccountPanelProps) {
  return <AddressBookPanel onNotice={onNotice} />;
}
