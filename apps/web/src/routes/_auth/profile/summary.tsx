import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Check, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Button } from "../../../components/ui/Button";
import {
  clearFeedback,
  getProfile,
  getRecommendations,
  refreshRecommendations,
  setFeedback,
  type RecommendationResponse,
} from "../../../lib/profile-api";
import { profileLabels } from "../../../lib/profile.labels";
import { api } from "../../../lib/api";

const profileKey = ["profile"];
const recommendationsKey = ["recommendations"];
const recommendationStatusKey = ["recommendation-status"];

function formatDuration(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return hours > 0
    ? `${hours}:${String(minutes % 60).padStart(2, "0")}:${String(remainingSeconds).padStart(2, "0")}`
    : `${String(minutes).padStart(2, "0")}:${String(remainingSeconds).padStart(2, "0")}`;
}

function ProfileSummaryPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const statusPollingStarted = useRef(Date.now());
  const previouslyRunning = useRef(false);
  const [feedbackError, setFeedbackError] = useState(false);
  const [refreshError, setRefreshError] = useState(false);
  const profileQuery = useQuery({ queryKey: profileKey, queryFn: getProfile });
  const recommendationsQuery = useQuery({
    queryKey: recommendationsKey,
    queryFn: getRecommendations,
  });
  const recommendationStatusQuery = useQuery({
    queryKey: recommendationStatusKey,
    queryFn: () => api<{ status: "running" | "idle" }>("/users/me/recommendations/status"),
    refetchInterval: (query) => {
      if (Date.now() - statusPollingStarted.current >= 60_000) return false;
      return query.state.data?.status === "idle" ? false : 3_000;
    },
  });
  useEffect(() => {
    const status = recommendationStatusQuery.data?.status;
    if (status === "running") previouslyRunning.current = true;
    if (status === "idle" && previouslyRunning.current) {
      previouslyRunning.current = false;
      void queryClient.invalidateQueries({ queryKey: recommendationsKey });
    }
  }, [recommendationStatusQuery.data?.status, queryClient]);

  const feedbackMutation = useMutation({
    mutationFn: async ({
      videoId,
      rating,
    }: {
      videoId: string;
      rating: "like" | "dislike" | null;
    }) => {
      if (rating === null) await clearFeedback(videoId);
      else await setFeedback(videoId, rating);
    },
    onMutate: async ({ videoId, rating }) => {
      setFeedbackError(false);
      await queryClient.cancelQueries({ queryKey: recommendationsKey });
      const previous =
        queryClient.getQueryData<RecommendationResponse>(recommendationsKey);
      queryClient.setQueryData<RecommendationResponse>(
        recommendationsKey,
        (current) =>
          current
            ? {
                ...current,
                videos: current.videos.map((video) =>
                  video.id === videoId
                    ? { ...video, myFeedback: rating }
                    : video,
                ),
              }
            : current,
      );
      return { previous };
    },
    onError: (_error, _variables, context) => {
      setFeedbackError(true);
      if (context?.previous) {
        queryClient.setQueryData(recommendationsKey, context.previous);
      }
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: recommendationsKey }),
  });

  const refreshMutation = useMutation({
    mutationFn: refreshRecommendations,
    onSuccess: async () => {
      setRefreshError(false);
      await queryClient.invalidateQueries({ queryKey: recommendationsKey });
    },
    onError: () => setRefreshError(true),
  });

  const profile = profileQuery.data;
  const recommendations = recommendationsQuery.data?.videos ?? [];
  const isLoading = profileQuery.isLoading || recommendationsQuery.isLoading;
  const hasError = profileQuery.isError || recommendationsQuery.isError;
  const bmi = profile
    ? (profile.weightKg / (profile.heightCm / 100) ** 2)
        .toFixed(1)
        .replace(".", ",")
    : null;
  const baseText = profile
    ? `Com base em: ${profileLabels.goal[profile.goal]} · ${profileLabels.level[profile.level]} · ${profile.daysPerWeek}x por semana · ${profile.equipment.map((item) => profileLabels.equipment[item]).join(" e ")}`
    : "";

  return (
    <div className="text-foreground lg:flex lg:h-full lg:min-h-0 lg:flex-col">
      <div className="mb-3 shrink-0">
        <p className="mb-2 text-right text-sm font-medium text-muted-foreground">
          Passo 2 de 3 · Perfil salvo
        </p>
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
          Seu perfil está pronto!
        </h1>
        <p className="mt-1 text-sm text-muted-foreground sm:text-base">
          Confira seus dados e veja os vídeos escolhidos para o seu objetivo.
        </p>
      </div>

      {isLoading ? (
        <p className="rounded-3xl border border-border bg-surface p-8 text-muted-foreground">
          Carregando seu resumo...
        </p>
      ) : hasError || !profile ? (
        <div className="rounded-3xl border border-border bg-surface p-8">
          <p className="text-danger">
            Não foi possível carregar seu perfil e as recomendações.
          </p>
          <Button
            className="mt-5"
            onClick={() => navigate({ to: "/profile/setup" })}
          >
            Abrir perfil
          </Button>
        </div>
      ) : (
        <div className="grid items-start gap-4 lg:min-h-0 lg:flex-1 lg:items-stretch lg:grid-cols-[minmax(0,0.4fr)_minmax(0,0.6fr)]">
          <section className="rounded-2xl border border-border bg-surface p-4 sm:p-5">
            <h2 className="text-base font-extrabold uppercase tracking-wider">
              Dados físicos e medidas
            </h2>
            <div className="mt-3 grid grid-cols-3 gap-2">
              <Measure label="Altura" value={`${profile.heightCm} cm`} />
              <Measure label="Peso" value={`${profile.weightKg} kg`} />
              <Measure label="IMC" value={bmi ?? "—"} />
            </div>
            {(profile.chestCm !== null ||
              profile.waistCm !== null ||
              profile.hipCm !== null) && (
              <div className="mt-5">
                <h3 className="mb-3 text-sm font-bold">Medidas corporais</h3>
                <div className="grid grid-cols-3 gap-3">
                  {profile.chestCm !== null && (
                    <Measure label="Peito" value={`${profile.chestCm} cm`} />
                  )}
                  {profile.waistCm !== null && (
                    <Measure label="Cintura" value={`${profile.waistCm} cm`} />
                  )}
                  {profile.hipCm !== null && (
                    <Measure label="Quadril" value={`${profile.hipCm} cm`} />
                  )}
                </div>
              </div>
            )}

            <div className="mt-6 border-t border-border pt-5">
              <h2 className="text-base font-extrabold uppercase tracking-wider">
                Sua rotina e metas
              </h2>
              <ProfileDetail label="Objetivo">
                <Chip>{profileLabels.goal[profile.goal]}</Chip>
              </ProfileDetail>
              <ProfileDetail label="Nível de experiência">
                <Chip>{profileLabels.level[profile.level]}</Chip>
              </ProfileDetail>
              <ProfileDetail label="Dias de treino por semana">
                <Chip>{profile.daysPerWeek} dias</Chip>
              </ProfileDetail>
              <ProfileDetail label="Equipamentos em casa">
                <div className="flex flex-wrap gap-2">
                  {profile.equipment.map((item) => (
                    <Chip key={item}>{profileLabels.equipment[item]}</Chip>
                  ))}
                </div>
              </ProfileDetail>
            </div>

            <Button
              type="button"
              variant="outline"
              className="mt-4 min-h-10 w-full"
              onClick={() => navigate({ to: "/profile/setup" })}
            >
              Editar perfil
            </Button>
          </section>

          <section className="flex min-h-0 flex-col rounded-2xl border border-border bg-surface p-4 sm:p-5">
            <div className="mb-3 shrink-0">
              <h2 className="text-base font-extrabold uppercase tracking-wider">
                Vídeos recomendados
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                {baseText}
              </p>
            </div>
            {recommendationsQuery.isError ? (
              <p className="rounded-2xl border border-border bg-input p-5 text-danger">
                Não foi possível carregar os vídeos.
              </p>
            ) : recommendations.length === 0 ? (
              <div className="rounded-2xl border border-border bg-input p-5 text-muted-foreground">
                {recommendationStatusQuery.data?.status === "running" ? <p>Buscando vídeos para o seu perfil...</p> : <p>
                  Ainda estamos buscando vídeos para o seu perfil. Tente
                  atualizar em instantes.
                </p>}
                <Button
                  type="button"
                  className="mt-4"
                  disabled={refreshMutation.isPending}
                  onClick={() => refreshMutation.mutate()}
                >
                  {refreshMutation.isPending
                    ? "Atualizando..."
                    : "Buscar vídeos"}
                </Button>
                {refreshError && (
                  <p role="alert" className="mt-3 text-sm text-danger">
                    Voc&ecirc; j&aacute; pediu uma atualiza&ccedil;&atilde;o
                    recentemente. Tente novamente mais tarde.
                  </p>
                )}
              </div>
            ) : (
              <div className="min-h-0 space-y-2 overflow-y-auto lg:flex-1">
                {recommendations.map((video) => (
                  <article
                    key={video.id}
                    className="grid gap-3 rounded-xl border border-border bg-input/70 p-2 sm:grid-cols-[minmax(130px,180px)_minmax(0,1fr)_140px] sm:items-center sm:gap-3 sm:p-3"
                  >
                    <a
                      href={`https://www.youtube.com/watch?v=${video.youtubeId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group relative block aspect-video overflow-hidden rounded-xl bg-input"
                      aria-label={`Assistir: ${video.title}`}
                    >
                      <img
                        src={video.thumbnailUrl ?? undefined}
                        onError={(event) => {
                          event.currentTarget.onerror = null;
                          event.currentTarget.style.display = "none";
                        }}
                        alt=""
                        className="h-full w-full object-cover brightness-[0.55] transition duration-300 group-hover:brightness-75"
                      />
                      <span className="absolute inset-0 grid place-items-center text-white">
                        <span className="grid size-11 place-items-center rounded-full bg-primary shadow-lg">
                          <Play className="ml-1 size-5 fill-current" />
                        </span>
                      </span>
                      <span className="absolute bottom-1.5 right-1.5 rounded bg-black px-1.5 py-0.5 text-xs font-bold text-white">
                        {formatDuration(video.durationSeconds)}
                      </span>
                    </a>
                    <div className="min-w-0">
                      <h3 className="font-bold leading-snug">{video.title}</h3>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {video.channelTitle ?? video.channel} · YouTube
                      </p>
                      {video.reason && (
                        <div className="mt-1">
                          <span className="text-xs text-muted-foreground">
                            Sugerido por IA
                          </span>
                          <p className="line-clamp-2 text-sm text-muted-foreground">
                            {video.reason}
                          </p>
                        </div>
                      )}
                    </div>
                    <div className="grid gap-1.5">
                      <FeedbackButton
                        label="Gostei"
                        selected={video.myFeedback === "like"}
                        disabled={feedbackMutation.isPending}
                        onClick={() =>
                          feedbackMutation.mutate({
                            videoId: video.id,
                            rating: video.myFeedback === "like" ? null : "like",
                          })
                        }
                      />
                      <FeedbackButton
                        label="Não gostei"
                        selected={video.myFeedback === "dislike"}
                        disabled={feedbackMutation.isPending}
                        onClick={() =>
                          feedbackMutation.mutate({
                            videoId: video.id,
                            rating:
                              video.myFeedback === "dislike" ? null : "dislike",
                          })
                        }
                      />
                    </div>
                  </article>
                ))}
              </div>
            )}
            {feedbackError && (
              <p role="alert" className="mt-4 text-sm text-danger">
                Não foi possível salvar sua avaliação. Tente novamente.
              </p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function Measure({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-xl bg-input p-2.5">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-base font-extrabold leading-tight sm:text-lg">
        {value}
      </p>
    </div>
  );
}

function Chip({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex rounded-full border border-primary bg-primary/10 px-3.5 py-1.5 text-sm font-medium">
      {children}
    </span>
  );
}

function ProfileDetail({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="mt-4">
      <p className="mb-1.5 text-sm text-muted-foreground">{label}</p>
      {children}
    </div>
  );
}

function FeedbackButton({
  label,
  selected,
  disabled,
  onClick,
}: {
  label: string;
  selected: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={selected}
      disabled={disabled}
      onClick={onClick}
      className={`flex h-11 w-full items-center gap-2.5 rounded-xl border px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60 ${selected ? "border-primary bg-primary/10" : "border-border hover:bg-surface"}`}
    >
      <span
        aria-hidden="true"
        className={`grid size-5 shrink-0 place-items-center rounded-sm border ${selected ? "border-primary bg-primary text-white" : "border-muted-foreground bg-background"}`}
      >
        {selected && <Check className="size-4 stroke-[3]" />}
      </span>
      {label}
    </button>
  );
}

export const Route = createFileRoute("/_auth/profile/summary")({
  component: ProfileSummaryPage,
});
