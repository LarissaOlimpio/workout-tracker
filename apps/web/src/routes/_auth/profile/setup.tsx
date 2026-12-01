import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  createFileRoute,
  useNavigate,
  useRouter,
} from "@tanstack/react-router";
import { zodResolver } from "@hookform/resolvers/zod";
import { useController, useForm, useWatch } from "react-hook-form";
import { Button } from "../../../components/ui/Button";
import { Input } from "../../../components/ui/Input";
import { Label } from "../../../components/ui/Label";
import { ChipCheckbox } from "../../../components/profile/ChipCheckbox";
import { RadioCard } from "../../../components/profile/RadioCard";
import { UnitInput } from "../../../components/profile/UnitInput";
import {
  getProfile,
  saveProfile,
  type ProfileFormValues,
} from "../../../lib/profile-api";
import { profileSetupSchema } from "../../../lib/profile-schema";
import {
  daysOptions,
  type Equipment,
  equipmentOptions,
  goalOptions,
  levelOptions,
} from "../../../lib/profile-options";
import { profileLabels } from "../../../lib/profile.labels";

function maskDate(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

function ProfileSetupPage() {
  const navigate = useNavigate();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [loadError, setLoadError] = useState(false);
  const [validationAttempted, setValidationAttempted] = useState(false);
  const mutation = useMutation({
    mutationFn: saveProfile,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["recommendations"] });
      navigate({ to: "/profile/summary" });
    },
  });
  const {
    register,
    handleSubmit,
    setValue,
    getValues,
    formState: { errors },
    control,
  } = useForm<ProfileFormValues>({
    resolver: zodResolver(profileSetupSchema),
    defaultValues: {
      birthDate: "",
      heightCm: "",
      weightKg: "",
      targetWeightKg: "",
      chestCm: "",
      waistCm: "",
      hipCm: "",
      goal: undefined,
      level: undefined,
      days: undefined,
      equipment: [],
      contentLanguage: "pt",
    },
  });
  useEffect(() => {
    let active = true;
    getProfile()
      .then((profile) => {
        if (!active) return;
        const [year, month, day] = profile.birthDate.slice(0, 10).split("-");
        setValue("birthDate", `${day}/${month}/${year}`);
        setValue("heightCm", String(profile.heightCm));
        setValue("weightKg", String(profile.weightKg));
        setValue(
          "targetWeightKg",
          profile.targetWeightKg === null ? "" : String(profile.targetWeightKg),
        );
        setValue(
          "chestCm",
          profile.chestCm === null ? "" : String(profile.chestCm),
        );
        setValue(
          "waistCm",
          profile.waistCm === null ? "" : String(profile.waistCm),
        );
        setValue("hipCm", profile.hipCm === null ? "" : String(profile.hipCm));
        setValue("goal", profile.goal);
        setValue("level", profile.level);
        setValue("days", profile.daysPerWeek);
        setValue("equipment", profile.equipment);
        setValue("contentLanguage", profile.contentLanguage ?? "pt");
      })
      .catch((error: { status?: number }) => {
        if (!active) return;
        if (error.status !== 404) setLoadError(true);
      });
    return () => {
      active = false;
    };
  }, [setValue]);
  const selectedGoal = useWatch({ control, name: "goal" });
  const selectedLevel = useWatch({ control, name: "level" });
  const selectedEquipment = useWatch({ control, name: "equipment" }) ?? [];
  const { field: daysField } = useController({ name: "days", control });

  const onSubmit = handleSubmit(
    (values) => {
      setValidationAttempted(false);
      mutation.mutate(values);
    },
    () => setValidationAttempted(true),
  );
  const birthDateField = register("birthDate");

  return (
    <div className="text-foreground">
      <div className="mb-4">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
          Cadastro do perfil
        </h1>
        <p className="mt-2 text-base text-muted-foreground sm:text-lg">
          Insira suas informações para começarmos a acompanhar sua evolução!
        </p>
      </div>

      <form className="space-y-3" noValidate onSubmit={onSubmit}>
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <section className="rounded-2xl border border-border bg-surface p-4">
            <h2 className="mb-3 text-base font-bold uppercase tracking-wide">
              Dados físicos e medidas
            </h2>

            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="birthDate">Data de nascimento</Label>
                <Input
                  id="birthDate"
                  type="text"
                  inputMode="numeric"
                  autoComplete="bday"
                  placeholder="dd/mm/aaaa"
                  maxLength={10}
                  {...birthDateField}
                  onChange={(event) => {
                    event.currentTarget.value = maskDate(
                      event.currentTarget.value,
                    );
                    void birthDateField.onChange(event);
                  }}
                />
                {errors.birthDate && (
                  <p className="text-sm text-danger">
                    {errors.birthDate.message}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="heightCm">Altura</Label>
                  <UnitInput
                    id="heightCm"
                    unit="cm"
                    type="text"
                    inputMode="decimal"
                    placeholder="170"
                    aria-describedby={
                      errors.heightCm ? "heightCm-error" : undefined
                    }
                    {...register("heightCm")}
                  />
                  {errors.heightCm && (
                    <p id="heightCm-error" className="text-sm text-danger">
                      {errors.heightCm.message}
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="weightKg">Peso</Label>
                  <UnitInput
                    id="weightKg"
                    unit="kg"
                    type="text"
                    inputMode="decimal"
                    placeholder="72"
                    aria-describedby={
                      errors.weightKg ? "weightKg-error" : undefined
                    }
                    {...register("weightKg")}
                  />
                  {errors.weightKg && (
                    <p id="weightKg-error" className="text-sm text-danger">
                      {errors.weightKg.message}
                    </p>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="targetWeightKg">Meta de peso (kg)</Label>
                <UnitInput
                  id="targetWeightKg"
                  unit="kg"
                  type="text"
                  inputMode="decimal"
                  placeholder="68"
                  aria-describedby={
                    errors.targetWeightKg ? "targetWeightKg-error" : undefined
                  }
                  {...register("targetWeightKg")}
                />
                {errors.targetWeightKg && (
                  <p id="targetWeightKg-error" className="text-sm text-danger">
                    {errors.targetWeightKg.message}
                  </p>
                )}
              </div>

              <div className="border-t border-border pt-5">
                <h3 className="font-semibold">Medidas corporais</h3>
                <p className="text-sm text-muted-foreground">
                  Use uma fita métrica, sem apertar.
                </p>
                <div className="mt-2 grid grid-cols-1 gap-4 sm:grid-cols-3">
                  {(
                    [
                      ["chestCm", "Peito", "Na linha dos mamilos"],
                      ["waistCm", "Cintura", "Na altura do umbigo"],
                      ["hipCm", "Quadril", "Na parte mais larga"],
                    ] as const
                  ).map(([name, label, hint]) => (
                    <div key={name} className="space-y-1.5">
                      <Label htmlFor={name}>{label}</Label>
                      <UnitInput
                        id={name}
                        unit="cm"
                        type="text"
                        inputMode="decimal"
                        placeholder="--"
                        aria-describedby={
                          errors[name] ? `${name}-error` : undefined
                        }
                        {...register(name)}
                      />
                      {errors[name] ? (
                        <p id={`${name}-error`} className="text-sm text-danger">
                          {errors[name]?.message}
                        </p>
                      ) : (
                        <p className="text-xs text-muted-foreground">{hint}</p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-border bg-surface p-4">
            <h2 className="mb-3 text-base font-bold uppercase tracking-wide">
              Sua rotina e metas
            </h2>

            <fieldset>
              <legend className="mb-2 font-medium">Objetivo</legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {goalOptions.map((goal) => (
                  <RadioCard
                    key={goal}
                    value={goal}
                    checked={selectedGoal === goal}
                    {...register("goal")}
                  >
                    {profileLabels.goal[goal]}
                  </RadioCard>
                ))}
              </div>
              {errors.goal && (
                <p className="mt-2 text-sm text-danger">
                  {errors.goal.message}
                </p>
              )}
            </fieldset>

            <fieldset className="mt-4">
              <legend className="mb-2 font-medium">Nível de experiência</legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {levelOptions.map((level) => (
                  <RadioCard
                    key={level}
                    value={level}
                    checked={selectedLevel === level}
                    {...register("level")}
                    className="min-h-24"
                  >
                    {profileLabels.level[level]}
                    <span className="mt-1 block text-sm font-normal leading-snug text-muted-foreground">
                      {profileLabels.levelDescription[level]}
                    </span>
                  </RadioCard>
                ))}
              </div>
              {errors.level && (
                <p className="mt-2 text-sm text-danger">
                  {errors.level.message}
                </p>
              )}
            </fieldset>

            <div className="mt-4 space-y-1.5">
              <Label htmlFor="contentLanguage">Idioma dos vídeos</Label>
              <select
                id="contentLanguage"
                className="flex h-10 w-full rounded-md border border-border bg-input px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2 focus:ring-offset-background"
                {...register("contentLanguage")}
              >
                {(["pt", "en"] as const).map((language) => (
                  <option key={language} value={language}>
                    {profileLabels.contentLanguage[language]}
                  </option>
                ))}
              </select>
            </div>

            <fieldset className="mt-4">
              <legend className="mb-2 font-medium">
                Dias de treino por semana
              </legend>
              <div className="flex flex-wrap gap-2.5">
                {daysOptions.map((day) => (
                  <RadioCard
                    key={day}
                    value={day}
                    checked={daysField.value === day}
                    name={daysField.name}
                    ref={daysField.ref}
                    onBlur={daysField.onBlur}
                    onChange={() => daysField.onChange(day)}
                    className="size-12 items-center justify-center rounded-xl p-0"
                  >
                    {day}
                  </RadioCard>
                ))}
              </div>
              {errors.days && (
                <p className="mt-2 text-sm text-danger">
                  {errors.days.message}
                </p>
              )}
            </fieldset>
          </section>
        </div>

        <section className="rounded-2xl border border-border bg-surface p-4">
          <fieldset>
            <legend className="text-base font-bold uppercase tracking-wide">
              Equipamentos em casa
            </legend>
            <p className="mb-4 text-sm text-muted-foreground">
              Marque tudo o que você tem. Escolher “Nenhum” desmarca as outras
              opções.
            </p>
            <div className="flex flex-wrap gap-2.5">
              {equipmentOptions.map((equipment) => (
                <ChipCheckbox
                  key={equipment}
                  name="equipment"
                  value={equipment}
                  checked={selectedEquipment.includes(equipment)}
                  onBlur={register("equipment").onBlur}
                  ref={register("equipment").ref}
                  onChange={(event) => {
                    const checked = event.currentTarget.checked;
                    const current = getValues("equipment") ?? [];
                    const next: Equipment[] =
                      equipment === "none"
                        ? checked
                          ? ["none"]
                          : []
                        : checked
                          ? [
                              ...current.filter((item) => item !== "none"),
                              equipment,
                            ]
                          : current.filter((item) => item !== equipment);
                    setValue("equipment", next, {
                      shouldDirty: true,
                      shouldValidate: true,
                    });
                  }}
                >
                  {profileLabels.equipment[equipment]}
                </ChipCheckbox>
              ))}
            </div>
            {errors.equipment && (
              <p className="mt-3 text-sm text-danger">
                {errors.equipment.message}
              </p>
            )}
          </fieldset>
        </section>

        {(validationAttempted || mutation.isError || loadError) && (
          <p className="text-right text-sm text-danger">
            {validationAttempted
              ? "Revise os campos destacados antes de continuar."
              : "Não foi possível salvar seu perfil. Tente novamente."}
          </p>
        )}
        <div className="flex flex-col-reverse justify-end gap-3 sm:flex-row">
          <Button
            type="button"
            variant="outline"
            onClick={() => router.history.back()}
          >
            Voltar
          </Button>
          <Button
            type="submit"
            className="min-w-56"
            disabled={mutation.isPending}
          >
            {mutation.isPending ? "Salvando..." : "Salvar e continuar"}
          </Button>
        </div>
      </form>
    </div>
  );
}

export const Route = createFileRoute("/_auth/profile/setup")({
  component: ProfileSetupPage,
});
