import { identityRequest, updateStoredUser } from "./authApi";
import type {
  AddressRequestInput,
  AddressUpdateInput,
  UserAddress,
  UserProfile,
  UpdateProfileInput,
} from "../types/authType";

export async function getMyProfile(): Promise<UserProfile> {
  return identityRequest<UserProfile>({
    method: "GET",
    url: "/me",
  });
}

export async function updateMyProfile(
  input: UpdateProfileInput,
): Promise<UserProfile> {
  const profile = await identityRequest<UserProfile>({
    method: "PATCH",
    url: "/me",
    data: input,
  });
  updateStoredUser(profile);
  return profile;
}

export async function getMyAddresses(): Promise<{
  items: UserAddress[];
  total: number;
  empty: boolean;
}> {
  return identityRequest({
    method: "GET",
    url: "/me/addresses",
  });
}

export async function createMyAddress(
  input: AddressRequestInput,
): Promise<UserAddress> {
  return identityRequest<UserAddress>({
    method: "POST",
    url: "/me/addresses",
    data: input,
  });
}

export async function updateMyAddress(
  addressId: string,
  input: AddressUpdateInput,
): Promise<UserAddress> {
  return identityRequest<UserAddress>({
    method: "PATCH",
    url: `/me/addresses/${encodeURIComponent(addressId)}`,
    data: input,
  });
}

export async function deleteMyAddress(
  addressId: string,
): Promise<{ id: string; deleted: boolean }> {
  return identityRequest({
    method: "DELETE",
    url: `/me/addresses/${encodeURIComponent(addressId)}`,
  });
}
