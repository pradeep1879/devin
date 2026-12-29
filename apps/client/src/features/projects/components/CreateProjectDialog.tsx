import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Dialog, Failure } from "@/components/ui";
import { Repositories } from "../../github/Repositories";
import { useCreateProject } from "../hooks/use-create-project";
import type { CreateProjectInput } from "../services/projects-api";
export function CreateProjectDialog({
  github,
  close,
}: {
  github: boolean;
  close: () => void;
}) {
  const create = useCreateProject();
  const [name, setName] = useState("");
  const navigate = useNavigate();
  function submit(input: CreateProjectInput) {
    if (!create.isPending)
      create.mutate(input, {
        onSuccess: (p) => {
          close();
          navigate("/?project=" + p.id);
        },
      });
  }
  return (
    <Dialog
      title={github ? "Import from GitHub" : "Create empty project"}
      close={close}
      busy={create.isPending}
    >
      <Failure error={create.error} />
      {github ? (
        <Repositories
          choose={(repositoryId) => submit({ repositoryId })}
          busy={
            create.isPending &&
            create.variables &&
            "repositoryId" in create.variables
              ? create.variables.repositoryId
              : undefined
          }
        />
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) submit({ name });
          }}
        >
          <label>
            Project name
            <input
              autoFocus
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="my-project"
            />
          </label>
          <button
            className="primary"
            disabled={create.isPending || !name.trim()}
          >
            {create.isPending ? "Creating…" : "Create project"}
          </button>
        </form>
      )}
    </Dialog>
  );
}
