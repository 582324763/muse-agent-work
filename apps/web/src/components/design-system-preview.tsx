"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import messages from "../messages/en.json";
import "./design-system-preview.css";
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardEyebrow,
  CardFooter,
  CardMedia,
  CardText,
  CardTitle,
  Chip,
  Container,
  Footer,
  Grid,
  Header,
  Input,
  Layout,
  Modal,
  ModalBody,
  ModalClose,
  ModalContent,
  ModalDescription,
  ModalError,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTrigger,
  Section,
  Select,
  Skeleton,
  SkeletonGroup,
  Textarea,
  ToastProvider,
  useToast
} from "./ui";

const m = messages.designSystem;

const colorTokens = [
  { name: m.tokenNames.bg, variable: "--color-bg" },
  { name: m.tokenNames.surface, variable: "--color-surface" },
  { name: m.tokenNames.surfaceMuted, variable: "--color-surface-muted" },
  { name: m.tokenNames.surfaceWarm, variable: "--color-surface-warm" },
  { name: m.tokenNames.border, variable: "--color-border" },
  { name: m.tokenNames.borderStrong, variable: "--color-border-strong" },
  { name: m.tokenNames.borderControl, variable: "--color-border-control" },
  { name: m.tokenNames.ink, variable: "--color-ink" },
  { name: m.tokenNames.inkSecondary, variable: "--color-ink-secondary" },
  { name: m.tokenNames.inkMuted, variable: "--color-ink-muted" },
  { name: m.tokenNames.brandPrimary, variable: "--color-brand-primary" },
  { name: m.tokenNames.brandPrimaryHover, variable: "--color-brand-primary-hover" },
  { name: m.tokenNames.brandPrimarySoft, variable: "--color-brand-primary-soft" },
  { name: m.tokenNames.accentSage, variable: "--color-accent-sage" },
  { name: m.tokenNames.accentSageSoft, variable: "--color-accent-sage-soft" },
  { name: m.tokenNames.success, variable: "--color-success" },
  { name: m.tokenNames.warning, variable: "--color-warning" },
  { name: m.tokenNames.warningSoft, variable: "--color-warning-soft" },
  { name: m.tokenNames.danger, variable: "--color-danger" },
  { name: m.tokenNames.dangerSoft, variable: "--color-danger-soft" },
  { name: m.tokenNames.focus, variable: "--color-focus" },
  { name: m.tokenNames.overlay, variable: "--color-overlay" }
] as const;

const variants = ["primary", "secondary", "outline", "ghost", "danger"] as const;
const sizes = ["sm", "md", "lg"] as const;

function PreviewBlock({
  title,
  description,
  children
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <Section>
      <Container>
        <h2 className="lumora-text-h2">{title}</h2>
        <p className="lumora-text-body">{description}</p>
        <div className="ds-preview-stack">{children}</div>
      </Container>
    </Section>
  );
}

function ToastTriggers() {
  const { toast } = useToast();

  return (
    <div className="ds-preview-row">
      <Button
        variant="outline"
        onClick={() =>
          toast({ variant: "success", title: m.toastSuccess, description: m.toastSuccessBody })
        }
      >
        {m.toastSuccess}
      </Button>
      <Button
        variant="outline"
        onClick={() =>
          toast({ variant: "warning", title: m.toastWarning, description: m.toastWarningBody })
        }
      >
        {m.toastWarning}
      </Button>
      <Button
        variant="outline"
        onClick={() =>
          toast({ variant: "error", title: m.toastError, description: m.toastErrorBody })
        }
      >
        {m.toastError}
      </Button>
      <Button
        variant="outline"
        onClick={() => toast({ variant: "info", title: m.toastInfo, description: m.toastInfoBody })}
      >
        {m.toastInfo}
      </Button>
      <Button
        variant="secondary"
        onClick={() => {
          toast({ variant: "success", title: m.toastSuccess, description: m.toastSuccessBody });
          toast({ variant: "warning", title: m.toastWarning, description: m.toastWarningBody });
          toast({ variant: "error", title: m.toastError, description: m.toastErrorBody });
          toast({ variant: "info", title: m.toastInfo, description: m.toastInfoBody });
        }}
      >
        {m.toastShowAll}
      </Button>
    </div>
  );
}

export function DesignSystemPreview() {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [loadingOpen, setLoadingOpen] = useState(false);
  const [errorOpen, setErrorOpen] = useState(false);
  const [chipSelected, setChipSelected] = useState(false);

  return (
    <ToastProvider
      max={3}
      duration={4000}
      providerLabel={m.toastTitle}
      viewportLabel={m.toastTitle}
      closeLabel={m.toastCloseLabel}
    >
      <Layout
        header={<Header content={m.header} cartCount={2} />}
        footer={<Footer content={m.footer} />}
        skipLinkLabel={m.skipLink}
      >
        <Section spacing="large">
          <Container>
            <h1 className="lumora-text-display">{m.title}</h1>
            <p className="lumora-text-body-lg">{m.subtitle}</p>
          </Container>
        </Section>

        <PreviewBlock title={m.tokensTitle} description={m.tokensDescription}>
          <div className="ds-preview-swatches">
            {colorTokens.map((token) => (
              <div key={token.variable} className="ds-preview-swatch">
                <span
                  className="ds-preview-swatch__chip"
                  style={{ backgroundColor: `var(${token.variable})` } as CSSProperties}
                  aria-hidden="true"
                />
                <span className="lumora-text-caption">{token.name}</span>
              </div>
            ))}
          </div>
          <div className="ds-preview-type">
            <p className="lumora-text-h1">{m.typeSamples.h1}</p>
            <p className="lumora-text-h2">{m.typeSamples.h2}</p>
            <p className="lumora-text-h3">{m.typeSamples.h3}</p>
            <p className="lumora-text-body-lg">{m.typeSamples.bodyLg}</p>
            <p className="lumora-text-body">{m.typeSamples.body}</p>
            <p className="lumora-text-sm">{m.typeSamples.sm}</p>
            <p className="lumora-text-caption">{m.typeSamples.caption}</p>
            <p className="lumora-text-body lumora-numeric">{m.typeSamples.numeric}</p>
          </div>
        </PreviewBlock>

        <Section tone="warm">
          <Container>
            <h2 className="lumora-text-h2">{m.buttonsTitle}</h2>
            <p className="lumora-text-body">{m.buttonsDescription}</p>
            <div className="ds-preview-stack">
              {variants.map((variant) => (
                <div key={variant} className="ds-preview-row">
                  <span className="ds-preview-label lumora-text-sm">{m.variants[variant]}</span>
                  {sizes.map((size) => (
                    <Button key={size} variant={variant} size={size}>
                      {m.sizes[size]}
                    </Button>
                  ))}
                  <Button variant={variant} className="lumora-btn--force-hover">
                    {m.states.hover}
                  </Button>
                  <Button variant={variant} disabled>
                    {m.states.disabled}
                  </Button>
                  <Button variant={variant} loading>
                    {m.states.loading}
                  </Button>
                </div>
              ))}
              <div className="ds-preview-row">
                <Button fullWidth>{m.states.fullWidth}</Button>
                <Button iconOnly variant="outline" aria-label={m.iconButtonLabel}>
                  <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                    <circle cx="8.8" cy="8.8" r="5.5" stroke="currentColor" strokeWidth="1.5" />
                    <path
                      d="M13 13l4 4"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                    />
                  </svg>
                </Button>
              </div>
            </div>
          </Container>
        </Section>

        <PreviewBlock title={m.inputsTitle} description={m.inputsDescription}>
          <Grid columns={1} columnsMd={2} columnsLg={2}>
            <Input
              label={m.inputLabel}
              type="email"
              required
              placeholder={m.inputPlaceholder}
              helperText={m.inputHelper}
              defaultValue=""
            />
            <Input
              label={m.inputLabel}
              type="email"
              required
              defaultValue="not-an-email"
              error={m.inputError}
            />
            <Input
              label={m.inputLabel}
              type="email"
              placeholder={m.inputPlaceholder}
              controlClassName="lumora-field__control--force-hover"
            />
            <Input label={m.inputDisabledLabel} defaultValue={m.inputDisabledValue} disabled />
            <Select
              label={m.selectLabel}
              required
              placeholder={m.selectPlaceholder}
              helperText={m.selectHelper}
              options={m.selectOptions.map((label) => ({ value: label, label }))}
            />
            <Select
              label={m.selectLabel}
              required
              error={m.selectError}
              options={m.selectOptions.map((label) => ({ value: label, label }))}
            />
            <Select
              label={m.selectDisabledLabel}
              defaultValue={m.selectDisabledValue}
              helperText={m.selectHelper}
              options={m.selectOptions.map((label) => ({ value: label, label }))}
              disabled
            />
            <Textarea
              label={m.textareaLabel}
              placeholder={m.textareaPlaceholder}
              helperText={m.textareaHelper}
              rows={3}
            />
            <Textarea label={m.textareaLabel} error={m.textareaError} rows={3} />
            <Textarea
              label={m.textareaDisabledLabel}
              defaultValue={m.textareaDisabledValue}
              rows={3}
              disabled
            />
          </Grid>
        </PreviewBlock>

        <PreviewBlock title={m.cardsTitle} description={m.cardsDescription}>
          <Grid columns={1} columnsMd={2} columnsLg={3}>
            <Card interactive>
              <CardMedia>
                <Badge variant="new" className="ds-preview-badge">
                  {m.badgeNew}
                </Badge>
              </CardMedia>
              <CardBody>
                <CardEyebrow>{m.cardEyebrow}</CardEyebrow>
                <CardTitle>{m.cardTitle}</CardTitle>
                <CardText className="lumora-numeric">{m.cardPrice}</CardText>
                <CardFooter>
                  <Button variant="outline" size="md" fullWidth>
                    {m.cardQuickAdd}
                  </Button>
                </CardFooter>
              </CardBody>
            </Card>
            <Card interactive className="lumora-card--force-hover">
              <CardMedia>
                <Badge variant="low-stock" className="ds-preview-badge">
                  {m.badgeLowStock}
                </Badge>
              </CardMedia>
              <CardBody>
                <CardEyebrow>{m.states.hover}</CardEyebrow>
                <CardTitle>{m.cardTitle}</CardTitle>
                <CardText className="lumora-numeric">{m.cardPrice}</CardText>
                <CardFooter>
                  <Button variant="outline" size="md" fullWidth>
                    {m.cardQuickAdd}
                  </Button>
                </CardFooter>
              </CardBody>
            </Card>
            <Card>
              <CardMedia>
                <Badge variant="sold-out" className="ds-preview-badge">
                  {m.badgeSoldOut}
                </Badge>
              </CardMedia>
              <CardBody>
                <CardEyebrow>{m.states.disabled}</CardEyebrow>
                <CardTitle>{m.cardTitle}</CardTitle>
                <CardText className="lumora-numeric">{m.cardPrice}</CardText>
                <CardFooter>
                  <Button variant="outline" size="md" fullWidth disabled>
                    {m.cardQuickAdd}
                  </Button>
                </CardFooter>
              </CardBody>
            </Card>
          </Grid>
          <div className="ds-preview-row">
            <Badge variant="new">{m.badgeNew}</Badge>
            <Badge variant="low-stock">{m.badgeLowStock}</Badge>
            <Badge variant="sold-out">{m.badgeSoldOut}</Badge>
            <Badge variant="in-stock">{m.badgeInStock}</Badge>
            <Badge variant="cart-count" aria-live="polite">
              2
            </Badge>
          </div>
          <div className="ds-preview-row" role="group" aria-label={m.chipLabel}>
            <Chip selected={chipSelected} onClick={() => setChipSelected((v) => !v)}>
              {chipSelected ? m.states.selected : m.chipLabel}
            </Chip>
            <Chip className="lumora-chip--force-hover">{m.states.hover}</Chip>
            <Chip disabled>{m.states.disabled}</Chip>
          </div>
        </PreviewBlock>

        <PreviewBlock title={m.modalTitle} description={m.modalDescription}>
          <div className="ds-preview-row">
            <Modal open={confirmOpen} onOpenChange={setConfirmOpen}>
              <ModalTrigger asChild>
                <Button variant="primary">{m.states.default}</Button>
              </ModalTrigger>
              <ModalContent closeLabel={m.header.drawerCloseLabel}>
                <ModalHeader>
                  <ModalTitle>{m.modalDialogTitle}</ModalTitle>
                  <ModalDescription>{m.modalDialogBody}</ModalDescription>
                </ModalHeader>
                <ModalFooter>
                  <ModalClose asChild>
                    <Button variant="outline">{m.modalKeep}</Button>
                  </ModalClose>
                  <ModalClose asChild>
                    <Button variant="danger">{m.modalConfirm}</Button>
                  </ModalClose>
                </ModalFooter>
              </ModalContent>
            </Modal>

            <Modal open={loadingOpen} onOpenChange={setLoadingOpen}>
              <ModalTrigger asChild>
                <Button variant="outline">{m.modalLoading}</Button>
              </ModalTrigger>
              <ModalContent closeLabel={m.header.drawerCloseLabel}>
                <ModalHeader>
                  <ModalTitle>{m.modalLoadingTitle}</ModalTitle>
                  <ModalDescription>{m.modalLoadingBody}</ModalDescription>
                </ModalHeader>
                <ModalBody aria-busy="true" aria-live="polite">
                  <Skeleton variant="line-md" />
                  <Skeleton variant="line-sm" />
                </ModalBody>
                <ModalFooter>
                  <ModalClose asChild>
                    <Button variant="outline">{m.modalKeep}</Button>
                  </ModalClose>
                </ModalFooter>
              </ModalContent>
            </Modal>

            <Modal open={errorOpen} onOpenChange={setErrorOpen}>
              <ModalTrigger asChild>
                <Button variant="outline">{m.modalError}</Button>
              </ModalTrigger>
              <ModalContent closeLabel={m.header.drawerCloseLabel}>
                <ModalHeader>
                  <ModalTitle>{m.modalErrorTitle}</ModalTitle>
                  <ModalDescription>{m.modalErrorBody}</ModalDescription>
                </ModalHeader>
                <ModalBody>
                  <ModalError>{m.modalErrorMessage}</ModalError>
                </ModalBody>
                <ModalFooter>
                  <ModalClose asChild>
                    <Button variant="outline">{m.modalKeep}</Button>
                  </ModalClose>
                </ModalFooter>
              </ModalContent>
            </Modal>
          </div>
        </PreviewBlock>

        <PreviewBlock title={m.toastTitle} description={m.toastDescription}>
          <ToastTriggers />
        </PreviewBlock>

        <PreviewBlock title={m.skeletonTitle} description={m.skeletonDescription}>
          <Grid columns={1} columnsMd={2} columnsLg={3}>
            <SkeletonGroup loadingLabel={m.skeletonLoadingLabel}>
              <Card>
                <Skeleton variant="media" />
                <CardBody>
                  <Skeleton variant="title" />
                  <Skeleton variant="line-sm" />
                  <Skeleton variant="line-md" />
                  <Skeleton variant="price" />
                </CardBody>
              </Card>
            </SkeletonGroup>
            <SkeletonGroup loadingLabel={m.skeletonLoadingLabel}>
              <Card>
                <CardBody>
                  <Skeleton variant="title" />
                  <Skeleton variant="line-md" />
                  <Skeleton variant="line-sm" />
                </CardBody>
              </Card>
            </SkeletonGroup>
            <SkeletonGroup loadingLabel={m.skeletonLoadingLabel}>
              <Skeleton variant="card" />
            </SkeletonGroup>
          </Grid>
        </PreviewBlock>

        <PreviewBlock title={m.layoutTitle} description={m.layoutDescription}>
          <Grid columns={1} columnsMd={2} columnsLg={3}>
            {[1, 2, 3].map((item) => (
              <Card key={item}>
                <CardBody>
                  <h3 className="lumora-text-h3">
                    {m.layoutHeading} {item}
                  </h3>
                  <CardText>{m.layoutBody}</CardText>
                </CardBody>
              </Card>
            ))}
          </Grid>
        </PreviewBlock>
      </Layout>
    </ToastProvider>
  );
}
