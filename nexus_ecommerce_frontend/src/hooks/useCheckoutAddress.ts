import { useEffect, useState } from "react";
import { getMyAddresses } from "../api/profileApi";
import { initialAddress, toCheckoutAddress } from "../utils/checkoutAddress";
import type { UserAddress } from "../types/authType";
import type { CheckoutAddressForm as AddressForm } from "../types/checkoutType";

export type AddressErrors = Partial<Record<keyof AddressForm, string>>;

/** Địa chỉ nhận hàng ở bước thanh toán: tải sổ địa chỉ, chọn mặc định, sửa tay. */
export function useCheckoutAddress(
  isLoggedIn: boolean,
  onGoToLogin: () => void,
) {
  const [address, setAddress] = useState(initialAddress);
  const [savedAddresses, setSavedAddresses] = useState<UserAddress[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(
    null,
  );
  const [addressesLoading, setAddressesLoading] = useState(false);
  const [addressErrors, setAddressErrors] = useState<AddressErrors>({});

  useEffect(() => {
    if (!isLoggedIn) {
      onGoToLogin();
      return;
    }

    setAddressesLoading(true);
    getMyAddresses()
      .then((result) => {
        const addresses = result.items;
        setSavedAddresses(addresses);
        const defaultAddress =
          addresses.find((item) => item.isDefault) ?? addresses[0];
        if (defaultAddress) {
          setSelectedAddressId(defaultAddress.id);
          setAddress(toCheckoutAddress(defaultAddress));
        }
      })
      .catch(() => {
        setSavedAddresses([]);
      })
      .finally(() => setAddressesLoading(false));
  }, [isLoggedIn, onGoToLogin]);

  const updateAddress = (field: keyof AddressForm, value: string) => {
    setSelectedAddressId(null);
    setAddress((current) => ({ ...current, [field]: value }));
    setAddressErrors((current) => ({ ...current, [field]: undefined }));
  };

  const selectAddress = (savedAddress: UserAddress | null) => {
    setSelectedAddressId(savedAddress?.id ?? null);
    setAddress(savedAddress ? toCheckoutAddress(savedAddress) : initialAddress);
    setAddressErrors({});
  };

  return {
    address,
    savedAddresses,
    selectedAddressId,
    addressesLoading,
    addressErrors,
    setAddressErrors,
    updateAddress,
    selectAddress,
  };
}
