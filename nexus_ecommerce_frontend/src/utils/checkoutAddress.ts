import type { UserAddress } from "../types/authType";
import type { CheckoutAddressForm as AddressForm } from "../types/checkoutType";

export const initialAddress: AddressForm = {
  recipientName: "",
  phone: "",
  addressLine1: "",
  addressLine2: "",
  district: "",
  city: "",
  postalCode: "700000",
  countryCode: "VN",
};

export function toCheckoutAddress(address: UserAddress): AddressForm {
  return {
    recipientName: address.recipientName,
    phone: address.phone,
    addressLine1: address.addressLine1,
    addressLine2: address.addressLine2 || "",
    district: address.district || "",
    city: address.province,
    postalCode: address.postalCode || "700000",
    countryCode: address.countryCode || "VN",
  };
}
