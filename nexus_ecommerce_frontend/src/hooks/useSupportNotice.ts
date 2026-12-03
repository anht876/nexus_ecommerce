import { useToast } from "../components/ToastProvider";

export type SupportNotifier = {
  notifySuccess: (message: string) => void;
  notifyError: (message: string) => void;
};

export function useSupportNotice(): SupportNotifier {
  const { success, error } = useToast();
  return { notifySuccess: success, notifyError: error };
}
