import { CartPageSkeleton, CartPageStage } from "../../../../components/cart-page-content";

export default function CartLoading() {
  return (
    <CartPageStage>
      <CartPageSkeleton />
    </CartPageStage>
  );
}
