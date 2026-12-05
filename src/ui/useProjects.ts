import { useEffect, useState } from "react";
import { listProjects, onProjectsChange, type Project } from "./projects";

/** Your knitting, as kept on this device, kept up to date as it changes - here, or in another tab. */
export const useProjects = (): Project[] => {
  const [knits, setKnits] = useState(listProjects);
  useEffect(() => onProjectsChange(() => setKnits(listProjects())), []);
  return knits;
};
